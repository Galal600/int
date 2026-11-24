from decimal import Decimal
import os
import re
from pathlib import Path

import mysql.connector
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from flask.views import MethodView
from mysql.connector import Error as MySQLError

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
app = Flask(__name__, static_folder=None)


class PayrollRepository:
    """طبقة الوصول إلى بيانات الرواتب في MySQL."""

    @staticmethod
    def connect():
        return mysql.connector.connect(
            host=os.getenv("DB_HOST", "127.0.0.1"),
            port=int(os.getenv("DB_PORT", "3306")),
            user=os.getenv("DB_USER", "root"),
            password=os.getenv("DB_PASSWORD", ""),
            database=os.getenv("DB_NAME", "al_tayibin_payroll"),
            charset="utf8mb4",
        )

    @staticmethod
    def serialize(row):
        return {
            "id": row["id"],
            "name": row["name"],
            "role": row["role"],
            "baseSalary": float(row["base_salary"] or 0),
            "allowances": float(row["allowances"] or 0),
            "bonus": float(row["bonus"] or 0),
            "deductions": float(row["deductions"] or 0),
        }

    def list_employees(self):
        connection = self.connect()
        try:
            cursor = connection.cursor(dictionary=True)
            cursor.execute("SELECT id, name, role, base_salary, allowances, bonus, deductions FROM employees ORDER BY created_at DESC, id DESC")
            return [self.serialize(row) for row in cursor.fetchall()]
        finally:
            connection.close()

    def create_employee(self, data):
        connection = self.connect()
        try:
            cursor = connection.cursor()
            cursor.execute(
                "INSERT INTO employees (name, role, base_salary, allowances, bonus, deductions) VALUES (%s, %s, %s, %s, %s, %s)",
                (data["name"], data["role"], data["baseSalary"], data["allowances"], data["bonus"], data["deductions"]),
            )
            employee_id = cursor.lastrowid
            connection.commit()
            cursor = connection.cursor(dictionary=True)
            cursor.execute("SELECT id, name, role, base_salary, allowances, bonus, deductions FROM employees WHERE id = %s", (employee_id,))
            return self.serialize(cursor.fetchone())
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def update_employee(self, employee_id, data):
        connection = self.connect()
        try:
            cursor = connection.cursor()
            cursor.execute(
                "UPDATE employees SET name=%s, role=%s, base_salary=%s, allowances=%s, bonus=%s, deductions=%s WHERE id=%s",
                (data["name"], data["role"], data["baseSalary"], data["allowances"], data["bonus"], data["deductions"], employee_id),
            )
            if cursor.rowcount == 0:
                cursor.execute("SELECT id FROM employees WHERE id = %s", (employee_id,))
                if cursor.fetchone() is None:
                    return None
            connection.commit()
            cursor = connection.cursor(dictionary=True)
            cursor.execute("SELECT id, name, role, base_salary, allowances, bonus, deductions FROM employees WHERE id = %s", (employee_id,))
            return self.serialize(cursor.fetchone())
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def delete_employee(self, employee_id):
        connection = self.connect()
        try:
            cursor = connection.cursor()
            cursor.execute("DELETE FROM employees WHERE id = %s", (employee_id,))
            deleted = cursor.rowcount > 0
            connection.commit()
            return deleted
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def payroll_report(self, month):
        connection = self.connect()
        try:
            cursor = connection.cursor(dictionary=True)
            cursor.execute("SELECT id, name, role, base_salary, allowances, bonus, deductions FROM employees ORDER BY name, id")
            employees = [self.serialize(row) for row in cursor.fetchall()]
            for employee in employees:
                employee["netSalary"] = max(0, employee["baseSalary"] + employee["allowances"] + employee["bonus"] - employee["deductions"])
            totals = {
                key: sum(item[key] for item in employees)
                for key in ("baseSalary", "allowances", "bonus", "deductions", "netSalary")
            }
            return {"month": month, "employees": employees, "totals": totals, "employeeCount": len(employees)}
        finally:
            connection.close()


class EmployeeCollectionAPI(MethodView):
    """واجهات عرض وإنشاء الموظفين."""

    def __init__(self, repository):
        self.repository = repository

    def get(self):
        try:
            return jsonify(self.repository.list_employees())
        except (MySQLError, ValueError) as error:
            app.logger.exception("Could not list employees: %s", error)
            return jsonify({"error": "تعذر الاتصال بقاعدة البيانات."}), 503

    def post(self):
        data, error = validate_employee(request.get_json(silent=True))
        if error:
            return jsonify({"error": error}), 400
        try:
            return jsonify(self.repository.create_employee(data)), 201
        except (MySQLError, ValueError) as error:
            app.logger.exception("Could not create employee: %s", error)
            return jsonify({"error": "تعذر حفظ الموظف في قاعدة البيانات."}), 503


class EmployeeItemAPI(MethodView):
    """واجهات تعديل وحذف موظف محدد."""

    def __init__(self, repository):
        self.repository = repository

    def put(self, employee_id):
        data, error = validate_employee(request.get_json(silent=True))
        if error:
            return jsonify({"error": error}), 400
        try:
            employee = self.repository.update_employee(employee_id, data)
            if employee is None:
                return jsonify({"error": "الموظف غير موجود."}), 404
            return jsonify(employee)
        except (MySQLError, ValueError) as error:
            app.logger.exception("Could not update employee: %s", error)
            return jsonify({"error": "تعذر تحديث بيانات الموظف."}), 503

    def delete(self, employee_id):
        try:
            if not self.repository.delete_employee(employee_id):
                return jsonify({"error": "الموظف غير موجود."}), 404
            return jsonify({"message": "تم حذف الموظف."})
        except (MySQLError, ValueError) as error:
            app.logger.exception("Could not delete employee: %s", error)
            return jsonify({"error": "تعذر حذف الموظف."}), 503


class PayrollReportAPI(MethodView):
    """واجهة تقارير الرواتب حسب الفترة المختارة."""

    def __init__(self, repository):
        self.repository = repository

    def get(self):
        month = request.args.get("month", "")
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
            return jsonify({"error": "حدد فترة صحيحة بصيغة YYYY-MM."}), 400
        try:
            return jsonify(self.repository.payroll_report(month))
        except (MySQLError, ValueError) as error:
            app.logger.exception("Could not create payroll report: %s", error)
            return jsonify({"error": "تعذر إنشاء تقرير الرواتب."}), 503


repository = PayrollRepository()
app.add_url_rule("/api/employees", view_func=EmployeeCollectionAPI.as_view("employee_collection", repository), methods=["GET", "POST"])
app.add_url_rule("/api/employees/<int:employee_id>", view_func=EmployeeItemAPI.as_view("employee_item", repository), methods=["PUT", "DELETE"])
app.add_url_rule("/api/reports", view_func=PayrollReportAPI.as_view("payroll_report", repository), methods=["GET"])


def validate_employee(payload):
    if not isinstance(payload, dict):
        return None, "بيانات الموظف غير صحيحة."
    name = str(payload.get("name", "")).strip()
    role = str(payload.get("role", "")).strip()
    if not name or len(name) > 70:
        return None, "اكتب اسم الموظف (حتى 70 حرفًا)."
    if not role or len(role) > 60:
        return None, "اكتب المسمى الوظيفي (حتى 60 حرفًا)."
    values = {}
    for key, label in (("baseSalary", "الراتب الأساسي"), ("allowances", "البدلات"), ("bonus", "المكافأة"), ("deductions", "الاستقطاعات")):
        try:
            amount = Decimal(str(payload.get(key, 0)))
        except Exception:
            return None, f"قيمة {label} غير صحيحة."
        if not amount.is_finite() or amount < 0 or amount > Decimal("999999999.99"):
            return None, f"قيمة {label} يجب أن تكون رقمًا موجبًا صالحًا."
        values[key] = amount.quantize(Decimal("0.01"))
    return {"name": name, "role": role, **values}, None


@app.get("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/<path:filename>")
def frontend_file(filename):
    if filename not in {"script.js", "style.css"}:
        return jsonify({"error": "الملف غير موجود."}), 404
    return send_from_directory(BASE_DIR, filename)


@app.get("/api/health")
def health():
    connection = None
    try:
        connection = repository.connect()
        return jsonify({"status": "ok", "database": "connected"})
    except (MySQLError, ValueError) as error:
        app.logger.error("Database health check failed: %s", error)
        return jsonify({"status": "error", "database": "unavailable"}), 503
    finally:
        if connection and connection.is_connected():
            connection.close()


if __name__ == "__main__":
    app.run(host=os.getenv("FLASK_HOST", "127.0.0.1"), port=int(os.getenv("FLASK_PORT", "5000")), debug=os.getenv("FLASK_DEBUG", "false").lower() == "true")
