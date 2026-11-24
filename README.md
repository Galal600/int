# AL-Tayibin Project — Payroll System

واجهة إدارة الرواتب تعمل مع Flask وMySQL. Flask يقدّم ملفات الواجهة وواجهات API من نفس العنوان، فلا يلزم إعداد CORS.

## المتطلبات

- Python 3.10 أو أحدث
- MySQL Server 8 أو أحدث

## تشغيل المشروع على Windows

1. افتح PowerShell داخل مجلد المشروع.
2. أنشئ بيئة Python وثبّت الحزم:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```

3. افتح عميل MySQL:

   ```powershell
   mysql -u root -p
   ```

   بعد إدخال كلمة المرور، شغّل مخطط قاعدة البيانات من موجّه MySQL:

   ```sql
   SOURCE schema.sql;
   ```

4. انسخ `.env.example` إلى `.env`، ثم اضبط `DB_USER` و`DB_PASSWORD` حسب إعداد MySQL لديك.
5. شغّل الخادم وافتح `http://127.0.0.1:5000`:

   ```powershell
   python app.py
   ```

## واجهات API

- `GET /api/health` — فحص اتصال MySQL.
- `GET /api/employees` — قراءة الموظفين.
- `POST /api/employees` — إضافة موظف.
- `PUT /api/employees/<id>` — تعديل موظف.
- `DELETE /api/employees/<id>` — حذف موظف.
- `GET /api/reports?month=YYYY-MM` — تقرير الفترة وإجمالياتها.

يحفظ سجل الموظف الراتب الأساسي والبدلات والمكافأة والاستقطاعات. يحسب الصافي: الأساسي + البدلات + المكافأة − الاستقطاعات، بحد أدنى صفر.

التقارير تعرض بيانات الرواتب الحالية للفترة المحددة؛ النظام لا يحتفظ بعد بكشوف تاريخية مجمدة لكل شهر. بيانات `localStorage` القديمة في المتصفح لا تُنقل تلقائيًا إلى MySQL.
