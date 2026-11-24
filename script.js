const employees = [];
const dialog = document.getElementById("employeeDialog");
const form = document.getElementById("employeeForm");
const search = document.getElementById("employeeSearch");
const toast = document.getElementById("toast");
let reportData = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `فشل الاتصال بالخادم (${response.status}).`);
  return body;
}
function money(n) {
  return new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n) || 0) + " ج.م";
}
function net(e) {
  return Math.max(0, Number(e.baseSalary) + Number(e.allowances) + Number(e.bonus || 0) - Number(e.deductions));
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function notice(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => toast.classList.remove("show"), 3000);
}
async function refreshEmployees() {
  const rows = await api("/api/employees");
  employees.splice(0, employees.length, ...rows);
  render();
}
function render() {
  const query = search.value.trim().toLocaleLowerCase("ar");
  const filtered = employees.filter(e => `${e.name} ${e.role}`.toLocaleLowerCase("ar").includes(query));
  document.getElementById("employeeTotal").textContent = new Intl.NumberFormat("ar-EG").format(employees.length);
  document.getElementById("grossTotal").textContent = money(employees.reduce((sum, e) => sum + Number(e.baseSalary) + Number(e.allowances) + Number(e.bonus || 0), 0));
  document.getElementById("deductionTotal").textContent = money(employees.reduce((sum, e) => sum + Number(e.deductions), 0));
  document.getElementById("netTotal").textContent = money(employees.reduce((sum, e) => sum + net(e), 0));
  document.getElementById("employeeCount").textContent = `${new Intl.NumberFormat("ar-EG").format(filtered.length)} موظف`;
  const empty = document.getElementById("emptyState");
  empty.classList.toggle("hidden", filtered.length > 0);
  empty.querySelector("h3").textContent = employees.length && query ? "لا توجد نتائج" : "لا يوجد موظفون بعد";
  empty.querySelector("p").textContent = employees.length && query ? "جرّب البحث باسم أو مسمى وظيفي مختلف." : "أضف بيانات الموظفين لبدء متابعة الرواتب.";
  document.getElementById("emptyAddButton").classList.toggle("hidden", employees.length > 0 && Boolean(query));
  document.getElementById("employeeRows").innerHTML = filtered.map(e => `
    <tr><td><div class="person-cell"><span class="avatar">${esc(e.name.trim()[0] || "م")}</span><strong>${esc(e.name)}</strong></div></td>
    <td>${esc(e.role)}</td><td>${money(e.baseSalary)}</td><td>${money(e.allowances)}</td><td>${money(e.bonus || 0)}</td><td>${money(e.deductions)}</td>
    <td><strong class="net-value">${money(net(e))}</strong></td><td><div class="row-actions"><button class="edit-button" data-action="edit" data-id="${e.id}">تعديل</button><button class="delete-button" data-action="delete" data-id="${e.id}">حذف</button></div></td></tr>`).join("");
  renderReport();
}
function openDialog(employee) {
  form.reset();
  document.getElementById("employeeId").value = employee?.id || "";
  document.getElementById("employeeName").value = employee?.name || "";
  document.getElementById("employeeRole").value = employee?.role || "";
  document.getElementById("baseSalary").value = employee?.baseSalary ?? "";
  document.getElementById("allowances").value = employee?.allowances ?? 0;
  document.getElementById("bonus").value = employee?.bonus ?? 0;
  document.getElementById("deductions").value = employee?.deductions ?? 0;
  document.getElementById("dialogTitle").textContent = employee ? "تعديل بيانات الموظف" : "إضافة موظف";
  updatePreview();
  dialog.showModal();
  document.getElementById("employeeName").focus();
}
function updatePreview() {
  const base = Number(document.getElementById("baseSalary").value) || 0;
  const allowances = Number(document.getElementById("allowances").value) || 0;
  const bonus = Number(document.getElementById("bonus").value) || 0;
  const deductions = Number(document.getElementById("deductions").value) || 0;
  document.getElementById("netPreview").textContent = money(Math.max(0, base + allowances + bonus - deductions));
}
async function renderReport() {
  const monthInput = document.getElementById("reportMonth");
  if (!monthInput.value) return;
  const requestedMonth = monthInput.value;
  try {
    const report = await api(`/api/reports?month=${encodeURIComponent(requestedMonth)}`);
    if (monthInput.value !== requestedMonth) return;
    reportData = report;
    const period = new Date(`${report.month}-15T12:00:00`).toLocaleDateString("ar-EG", { month: "long", year: "numeric" });
    document.getElementById("reportPeriod").textContent = period;
    document.getElementById("reportEmployeeCount").textContent = new Intl.NumberFormat("ar-EG").format(report.employeeCount);
    document.getElementById("reportEmpty").classList.toggle("hidden", report.employees.length > 0);
    document.getElementById("reportRows").innerHTML = report.employees.map(e => `
      <tr><td>${esc(e.name)}</td><td>${esc(e.role)}</td><td>${money(e.baseSalary)}</td><td>${money(e.allowances)}</td><td>${money(e.bonus)}</td><td>${money(e.deductions)}</td><td><strong class="net-value">${money(e.netSalary)}</strong></td></tr>`).join("");
    const t = report.totals;
    document.getElementById("reportTotals").innerHTML = report.employees.length ? `<tr><th colspan="2">الإجمالي</th><th>${money(t.baseSalary)}</th><th>${money(t.allowances)}</th><th>${money(t.bonus)}</th><th>${money(t.deductions)}</th><th>${money(t.netSalary)}</th></tr>` : "";
  } catch (error) {
    document.getElementById("reportRows").innerHTML = "";
    document.getElementById("reportTotals").innerHTML = "";
    document.getElementById("reportEmpty").classList.remove("hidden");
    document.getElementById("reportEmpty").querySelector("h3").textContent = "تعذر تحميل التقرير";
    document.getElementById("reportEmpty").querySelector("p").textContent = error.message;
  }
}
function downloadReport() {
  if (!reportData?.employees.length) { notice("لا توجد بيانات لتنزيلها."); return; }
  const t = reportData.totals;
  const rows = [["تقرير الرواتب", reportData.month], ["الموظف", "المسمى الوظيفي", "الراتب الأساسي (ج.م)", "البدلات (ج.م)", "المكافأة (ج.م)", "الاستقطاعات (ج.م)", "صافي الراتب (ج.م)"], ...reportData.employees.map(e => [e.name, e.role, e.baseSalary, e.allowances, e.bonus, e.deductions, e.netSalary]), ["الإجمالي", "", t.baseSalary, t.allowances, t.bonus, t.deductions, t.netSalary]];
  const cell = value => { let text = String(value ?? ""); if (/^[=+@\-]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; };
  const csv = "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = `payroll-report-${reportData.month}.csv`; anchor.click(); URL.revokeObjectURL(url);
  notice("تم تنزيل تقرير الرواتب.");
}

document.getElementById("addEmployeeButton").addEventListener("click", () => openDialog());
document.getElementById("emptyAddButton").addEventListener("click", () => openDialog());
document.getElementById("closeDialog").addEventListener("click", () => dialog.close());
document.getElementById("cancelDialog").addEventListener("click", () => dialog.close());
["baseSalary", "allowances", "bonus", "deductions"].forEach(id => document.getElementById(id).addEventListener("input", updatePreview));
search.addEventListener("input", render);
document.getElementById("employeeRows").addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const employee = employees.find(item => item.id === Number(button.dataset.id));
  if (!employee) return;
  if (button.dataset.action === "edit") { openDialog(employee); return; }
  if (!confirm(`هل تريد حذف الموظف ${employee.name}؟`)) return;
  try { await api(`/api/employees/${employee.id}`, { method: "DELETE" }); await refreshEmployees(); notice("تم حذف الموظف."); }
  catch (error) { notice(error.message); }
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const id = document.getElementById("employeeId").value;
  const payload = {
    name: document.getElementById("employeeName").value.trim(),
    role: document.getElementById("employeeRole").value.trim(),
    baseSalary: Number(document.getElementById("baseSalary").value),
    allowances: Number(document.getElementById("allowances").value),
    bonus: Number(document.getElementById("bonus").value),
    deductions: Number(document.getElementById("deductions").value)
  };
  try {
    await api(id ? `/api/employees/${id}` : "/api/employees", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
    await refreshEmployees(); dialog.close(); notice(id ? "تم تحديث بيانات الموظف." : "تمت إضافة الموظف.");
  } catch (error) { notice(error.message); }
});
document.getElementById("reportMonth").value = new Date().toISOString().slice(0, 7);
document.getElementById("reportMonth").addEventListener("change", renderReport);
document.getElementById("downloadReport").addEventListener("click", downloadReport);
document.getElementById("printReport").addEventListener("click", () => window.print());
document.getElementById("menuButton").addEventListener("click", () => document.querySelector(".nav-links").classList.toggle("open"));
document.querySelectorAll(".nav-links a").forEach(link => link.addEventListener("click", () => document.querySelector(".nav-links").classList.remove("open")));

refreshEmployees().catch(error => {
  notice(error.message);
  document.getElementById("reportEmpty").classList.remove("hidden");
  document.getElementById("reportEmpty").querySelector("h3").textContent = "تعذر الاتصال بالخادم";
  document.getElementById("reportEmpty").querySelector("p").textContent = "تأكد من تشغيل Flask وربطه بقاعدة MySQL.";
});
