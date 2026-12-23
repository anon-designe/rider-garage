/* ── Export Utilities ── PDF (jspdf) + Excel (xlsx) ─────────────── */

import { BIKE_STATUSES, BIKE_TYPES } from "@/types/bike";
import type { CellHookData, HookData } from "jspdf-autotable";

/* ── helpers ── */
function calcHours(clockIn: string, clockOut?: string) {
  const start = new Date(clockIn).getTime();
  const end = clockOut ? new Date(clockOut).getTime() : Date.now();
  return Math.max(0, (end - start) / 3_600_000);
}
function fmtHours(h: number) {
  const totalMinutes = Math.max(0, Math.round((Number.isFinite(h) ? h : 0) * 60));
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${hh}h ${String(mm).padStart(2, "0")}m`;
}
function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function fmtTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
function fileStamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
}
function nowStamp() {
  const d = new Date();
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${date} · ${time}`;
}

/* ────────────────────────────────────────────────────────────────
   EXCEL EXPORT
──────────────────────────────────────────────────────────────── */
export async function exportExcel(data: ExportData, period: string) {
  const XLSX = await import("xlsx");

  const wb = XLSX.utils.book_new();

  /* ── Drivers Sheet ── */
  const driverRows = data.driverStats.map((d) => ({
    ID: d.id,
    Name: d.name,
    Phone: d.phone,
    "App ID": d.appId ?? "—",
    Status: d.isActive ? "Active" : "Offline",
    Bike: d.bike?.plateNumber ?? "—",
    "Delivery Category": d.deliveryCategoryIds && d.deliveryCategoryIds.length > 0 
      ? d.deliveryCategoryIds.map(id => data.deliveryCategoryMap?.[id] ?? id).join(", ") 
      : "—",
    Orders: d.orders,
    Hours: fmtHours(d.hours),
    Sessions: d.sessions,
    "Avg. Rating": d.rating.toFixed(1),
  }));
  const driverSummary: Record<string, unknown> = {};
  Object.keys(driverRows[0] ?? {}).forEach((k, i) => { driverSummary[k] = i === 0 ? `Total: ${driverRows.length}` : ""; });
  const wsDrivers = XLSX.utils.json_to_sheet(driverRows.length ? [...driverRows, driverSummary] : driverRows);
  wsDrivers["!cols"] = [{ wch: 16 }, { wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsDrivers, "Drivers");

  /* ── Bikes Sheet ── */
  const bikeRows = data.bikes.map((b) => ({
    Plate: b.plateNumber,
    Type: b.bikeType,
    Color: b.color ?? "—",
    Status: b.status,
    Driver: b.driverId ? (data.driverMap[b.driverId] ?? b.driverId) : "—",
    Garage: b.garageId ? (data.garageMap?.[b.garageId] ?? b.garageId) : "—",
    "Reg. Date": fmtDate(b.registrationDate),
    Defect: b.defectDescription ?? "—",
    Notes: b.notes ?? "—",
  }));
  const bikeSummary: Record<string, unknown> = {};
  Object.keys(bikeRows[0] ?? {}).forEach((k, i) => { bikeSummary[k] = i === 0 ? `Total: ${bikeRows.length}` : ""; });
  const wsBikes = XLSX.utils.json_to_sheet(bikeRows.length ? [...bikeRows, bikeSummary] : bikeRows);
  wsBikes["!cols"] = [{ wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsBikes, "Fleet");

  /* ── Garages Sheet ── */
  if (data.garageStats) {
    const garageRows = data.garageStats.map((g) => ({
      Name: g.name,
      Location: g.location,
      Capacity: g.capacity,
      Drivers: g.driverCount,
      Bikes: g.bikeCount,
      Orders: g.orders,
      "Avg. Rating": g.rating > 0 ? g.rating.toFixed(1) : "—",
    }));
    const garageSummary: Record<string, unknown> = {};
    Object.keys(garageRows[0] ?? {}).forEach((k, i) => { garageSummary[k] = i === 0 ? `Total: ${garageRows.length}` : ""; });
    const wsGarages = XLSX.utils.json_to_sheet(garageRows.length ? [...garageRows, garageSummary] : garageRows);
    wsGarages["!cols"] = [{ wch: 22 }, { wch: 24 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsGarages, "Garages");
  }

  /* ── Attendance Sheet ── */
  const attRows = data.filteredRecords.map((r) => {
    const driver = data.driverMap[r.driverId] ?? r.driverId;
    const hours = calcHours(r.clockIn, r.clockOut);
    return {
      Driver: driver,
      "Clock In": fmtDate(r.clockIn),
      "Clock Out": r.clockOut ? fmtDate(r.clockOut) : "Active",
      Hours: fmtHours(hours),
      Orders: r.ordersDelivered,
      Rating: r.rating,
      Notes: r.notes ?? "—",
    };
  });
  const attSummary: Record<string, unknown> = {};
  Object.keys(attRows[0] ?? {}).forEach((k, i) => { attSummary[k] = i === 0 ? `Total: ${attRows.length}` : ""; });
  const wsAtt = XLSX.utils.json_to_sheet(attRows.length ? [...attRows, attSummary] : attRows);
  wsAtt["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsAtt, "Attendance");

  XLSX.writeFile(wb, `RiderGarage_Report_${period}_${fileStamp()}.xlsx`);
}

/* ────────────────────────────────────────────────────────────────
   PDF EXPORT
──────────────────────────────────────────────────────────────── */
type RGB = [number, number, number];

const PDF_COLORS = {
  navy: [15, 23, 42] as RGB,
  navySoft: [30, 41, 59] as RGB,
  teal: [13, 148, 136] as RGB,
  tealDark: [15, 118, 110] as RGB,
  tealDeep: [17, 94, 89] as RGB,
  tealLight: [204, 251, 241] as RGB,
  white: [255, 255, 255] as RGB,
  slate900: [15, 23, 42] as RGB,
  slate700: [51, 65, 85] as RGB,
  slate600: [71, 85, 105] as RGB,
  slate500: [100, 116, 139] as RGB,
  slate400: [148, 163, 184] as RGB,
  slate300: [203, 213, 225] as RGB,
  slate200: [226, 232, 240] as RGB,
  slate100: [241, 245, 249] as RGB,
  slate50: [248, 250, 252] as RGB,
  emerald: [4, 120, 87] as RGB,
  amber: [180, 83, 9] as RGB,
  red: [185, 28, 28] as RGB,
};

function periodLabel(period: string) {
  return period === "1m" ? "Last 1 month"
    : period === "3m" ? "Last 3 months"
    : period === "6m" ? "Last 6 months"
    : "All time";
}

function bikeTypeLabel(id: string) {
  return BIKE_TYPES.find((t) => t.id === id)?.label ?? id.replace(/_/g, " ");
}

function bikeStatusLabel(status: string) {
  return BIKE_STATUSES.find((s) => s.id === status)?.label ?? status;
}

export async function exportPDF(data: ExportData, period: string) {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 12;
  const CONTENT_W = pageW - M * 2;
  const CONTENT_TOP = 24;
  const BOTTOM_SAFE = pageH - 19;

  const periodText = periodLabel(period);
  const stamp = nowStamp();
  const reportTitle = "Rider Garage";
  const reportSubtitle = "Fleet Performance Report";

  const setFill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const setText = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);

  type DocWithTable = typeof doc & { lastAutoTable?: { finalY?: number } };
  const lastY = (fallback: number) => {
    const value = (doc as DocWithTable).lastAutoTable?.finalY;
    return typeof value === "number" ? value : fallback;
  };

  /* ── Aggregates ── */
  const drivers = data.driverStats;
  const bikes = data.bikes;
  const attendance = data.filteredRecords;
  const totalDrivers = drivers.length;
  const activeDrivers = drivers.filter((d) => d.isActive).length;
  const totalOrders = drivers.reduce((s, d) => s + (d.orders || 0), 0);
  const totalHours = attendance.length > 0
    ? attendance.reduce((s, r) => s + calcHours(r.clockIn, r.clockOut), 0)
    : drivers.reduce((s, d) => s + (d.hours || 0), 0);
  const totalSessions = drivers.reduce((s, d) => s + (d.sessions || 0), 0);
  const avgRating = attendance.length > 0
    ? attendance.reduce((s, r) => s + (r.rating || 0), 0) / attendance.length
    : (totalDrivers > 0 ? drivers.reduce((s, d) => s + (d.rating || 0), 0) / totalDrivers : 0);
  const totalBikes = bikes.length;
  const goodBikes = bikes.filter((b) => b.status === "good").length;
  const issueBikes = totalBikes - goodBikes;
  const garageStats = data.garageStats;
  const garageCount = garageStats?.length ?? new Set(bikes.map((b) => b.garageId).filter(Boolean)).size;
  const totalCapacity = garageStats?.reduce((s, g) => s + (g.capacity || 0), 0) ?? 0;

  /* ── Page chrome ── */
  const headedPages = new Set<number>([1]);

  function drawSlimHeader(pageNumber: number) {
    if (headedPages.has(pageNumber)) return;
    headedPages.add(pageNumber);

    setFill(PDF_COLORS.navy);
    doc.rect(0, 0, pageW, 14, "F");
    setFill(PDF_COLORS.teal);
    doc.rect(0, 14, pageW, 1.1, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.6);
    setText(PDF_COLORS.white);
    doc.text(reportTitle, M, 8.4);
    const titleW = doc.getTextWidth(reportTitle);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setText(PDF_COLORS.slate300);
    doc.text(`·  ${reportSubtitle}`, M + titleW + 2, 8.4);
    doc.text(`${periodText}  ·  Generated ${stamp}`, pageW - M, 8.4, { align: "right" });
  }

  function drawHeroHeader() {
    setFill(PDF_COLORS.navy);
    doc.rect(0, 0, pageW, 34, "F");
    setFill(PDF_COLORS.teal);
    doc.rect(0, 0, pageW, 1.6, "F");

    // Decorative accents
    setFill(PDF_COLORS.navySoft);
    doc.circle(pageW - 26, 6, 26, "F");
    setFill(PDF_COLORS.tealDeep);
    doc.circle(pageW - 26, 6, 17, "F");
    setFill(PDF_COLORS.navy);
    doc.circle(pageW - 26, 6, 24, "F");

    // Brand mark
    setFill(PDF_COLORS.teal);
    doc.roundedRect(M, 11, 13, 13, 3, 3, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    setText(PDF_COLORS.white);
    doc.text("RG", M + 6.5, 19.1, { align: "center" });

    doc.setFontSize(17);
    doc.text(reportTitle, M + 17, 17.6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    setText(PDF_COLORS.slate300);
    doc.text(reportSubtitle, M + 17, 23.2);

    // Period pill
    const pillText = `PERIOD · ${periodText.toUpperCase()}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    const pillTextW = doc.getTextWidth(pillText);
    const pillW = pillTextW + 9;
    const pillH = 7.2;
    const pillX = pageW - M - pillW;
    const pillY = 10.4;
    setFill(PDF_COLORS.tealDark);
    doc.roundedRect(pillX, pillY, pillW, pillH, 3.6, 3.6, "F");
    setText(PDF_COLORS.white);
    doc.text(pillText, pillX + pillW / 2, pillY + 4.75, { align: "center" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    setText(PDF_COLORS.slate300);
    doc.text(`Generated ${stamp}`, pageW - M, 25.8, { align: "right" });
  }

  function drawKpiCards(cards: { label: string; value: string; sub: string; accent: RGB }[], top: number) {
    const gap = 3;
    const cardW = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
    const cardH = 24;
    cards.forEach((card, i) => {
      const x = M + i * (cardW + gap);
      setFill(PDF_COLORS.slate50);
      setDraw(PDF_COLORS.slate200);
      doc.setLineWidth(0.2);
      doc.roundedRect(x, top, cardW, cardH, 2.4, 2.4, "FD");

      setFill(card.accent);
      doc.roundedRect(x + 3, top + 3, 7, 1.3, 0.65, 0.65, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.1);
      setText(PDF_COLORS.slate500);
      doc.text(card.label.toUpperCase(), x + 3, top + 8.9, { charSpace: 0.2 });

      doc.setFontSize(13);
      setText(PDF_COLORS.slate900);
      doc.text(card.value, x + 3, top + 15.6);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.1);
      setText(PDF_COLORS.slate500);
      doc.text(card.sub, x + 3, top + 20.6, { maxWidth: cardW - 6 });
    });
    return top + cardH;
  }

  function addFreshPage() {
    doc.addPage();
    const pageNumber = doc.getCurrentPageInfo().pageNumber;
    drawSlimHeader(pageNumber);
    return CONTENT_TOP;
  }

  function ensureSectionSpace(y: number, needed = 38) {
    if (y + needed > BOTTOM_SAFE) {
      return addFreshPage();
    }
    return y;
  }

  function drawSectionHeader(startY: number, index: number, title: string, meta: string) {
    const badge = 6.4;
    setFill(PDF_COLORS.teal);
    doc.roundedRect(M, startY, badge, badge, 1.6, 1.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    setText(PDF_COLORS.white);
    doc.text(String(index), M + badge / 2, startY + 4.45, { align: "center" });

    doc.setFontSize(11.5);
    setText(PDF_COLORS.slate900);
    doc.text(title, M + badge + 3, startY + 4.75);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    setText(PDF_COLORS.slate500);
    doc.text(meta, pageW - M, startY + 4.55, { align: "right" });

    setDraw(PDF_COLORS.slate200);
    doc.setLineWidth(0.25);
    doc.line(M, startY + badge + 2.3, pageW - M, startY + badge + 2.3);

    return startY + badge + 5.6;
  }

  const tableBase = {
    theme: "grid" as const,
    styles: {
      font: "helvetica",
      fontSize: 7.5,
      cellPadding: { top: 2.1, bottom: 2.1, left: 2.3, right: 2.3 },
      textColor: PDF_COLORS.slate700,
      lineColor: PDF_COLORS.slate200,
      lineWidth: 0.12,
      valign: "middle" as const,
      overflow: "linebreak" as const,
    },
    headStyles: {
      fillColor: PDF_COLORS.tealDark,
      textColor: PDF_COLORS.white,
      fontStyle: "bold" as const,
      fontSize: 7.1,
      cellPadding: { top: 2.5, bottom: 2.5, left: 2.3, right: 2.3 },
      lineColor: PDF_COLORS.tealDark,
      lineWidth: 0.12,
    },
    alternateRowStyles: { fillColor: PDF_COLORS.slate50 },
    footStyles: {
      fillColor: PDF_COLORS.tealLight,
      textColor: PDF_COLORS.slate900,
      fontStyle: "bold" as const,
      fontSize: 7.3,
      lineColor: PDF_COLORS.tealLight,
      lineWidth: 0.12,
    },
    margin: { top: CONTENT_TOP, left: M, right: M, bottom: 19 },
    rowPageBreak: "avoid" as const,
    showFoot: "lastPage" as const,
    didDrawPage: (hook: HookData) => {
      if (hook.pageNumber > 1) drawSlimHeader(hook.pageNumber);
    },
  };

  const emptyBody = (cols: number, message: string) => [[{
    content: message,
    colSpan: cols,
    styles: { halign: "center" as const, textColor: PDF_COLORS.slate500, fontStyle: "normal" as const, cellPadding: 5.5 },
  }]];

  /* ── Page 1: hero + KPI strip ── */
  drawHeroHeader();

  const kpiBottom = drawKpiCards([
    { label: "Drivers", value: String(totalDrivers), sub: `${activeDrivers} active on shift`, accent: PDF_COLORS.teal },
    { label: "Total Orders", value: String(totalOrders), sub: `${totalSessions} sessions logged`, accent: PDF_COLORS.teal },
    { label: "Hours Logged", value: fmtHours(totalHours), sub: `${attendance.length} attendance records`, accent: PDF_COLORS.teal },
    { label: "Avg. Rating", value: avgRating > 0 ? avgRating.toFixed(1) : "—", sub: "Driver performance", accent: PDF_COLORS.amber },
    { label: "Fleet Bikes", value: String(totalBikes), sub: `${goodBikes} good · ${issueBikes} need attention`, accent: PDF_COLORS.emerald },
    { label: "Garages", value: String(garageCount), sub: garageStats ? `Capacity ${totalCapacity} bikes` : "Across the fleet", accent: PDF_COLORS.teal },
  ], 41);

  let y = kpiBottom + 10;

  /* ── 1. Driver Performance ── */
  y = ensureSectionSpace(y, 40);
  y = drawSectionHeader(y, 1, "Driver Performance", `${totalDrivers} driver${totalDrivers === 1 ? "" : "s"}  ·  ${activeDrivers} active`);
  {
    const avgDriverRating = totalDrivers > 0
      ? drivers.reduce((s, d) => s + (d.rating || 0), 0) / totalDrivers
      : 0;
    autoTable(doc, {
      ...tableBase,
      startY: y,
      head: [["ID", "Driver", "App ID", "Status", "Bike", "Delivery Category", "Orders", "Hours", "Sessions", "Avg. Rating"]],
      body: totalDrivers === 0
        ? emptyBody(10, "No driver data available for this period.")
        : drivers.map((d) => [
            d.id,
            d.name,
            d.appId ?? "—",
            d.isActive ? "Active" : "Offline",
            d.bike?.plateNumber ?? "—",
            d.deliveryCategoryIds && d.deliveryCategoryIds.length > 0
              ? d.deliveryCategoryIds.map((id) => data.deliveryCategoryMap?.[id] ?? id).join(", ")
              : "—",
            String(d.orders),
            fmtHours(d.hours),
            String(d.sessions),
            d.rating > 0 ? d.rating.toFixed(1) : "—",
          ]),
      foot: totalDrivers === 0 ? [] : [[
        { content: `Totals · ${totalDrivers} driver${totalDrivers === 1 ? "" : "s"}`, colSpan: 6 },
        String(totalOrders),
        fmtHours(drivers.reduce((s, d) => s + (d.hours || 0), 0)),
        String(totalSessions),
        avgDriverRating > 0 ? avgDriverRating.toFixed(1) : "—",
      ]],
      columnStyles: {
        0: { cellWidth: 22, fontStyle: "bold" },
        1: { cellWidth: 46, fontStyle: "bold", textColor: PDF_COLORS.slate900 },
        2: { cellWidth: 24 },
        3: { cellWidth: 18 },
        4: { cellWidth: 26 },
        5: { cellWidth: 48 },
        6: { cellWidth: 20, halign: "right" },
        7: { cellWidth: 22, halign: "right" },
        8: { cellWidth: 22, halign: "right" },
        9: { cellWidth: "auto", halign: "right" },
      },
      didParseCell: (hook: CellHookData) => {
        if (hook.section !== "body" || hook.column.index !== 3) return;
        const active = String(hook.cell.raw) === "Active";
        hook.cell.styles.textColor = active ? PDF_COLORS.emerald : PDF_COLORS.slate500;
        hook.cell.styles.fontStyle = "bold";
      },
    });
    y = lastY(y + 18) + 11;
  }

  /* ── 2. Fleet Status ── */
  y = ensureSectionSpace(y, 40);
  y = drawSectionHeader(y, 2, "Fleet Status", `${totalBikes} bike${totalBikes === 1 ? "" : "s"}  ·  ${goodBikes} good  ·  ${issueBikes} need attention`);
  {
    autoTable(doc, {
      ...tableBase,
      startY: y,
      head: [["Plate", "Type", "Color", "Status", "Driver", "Garage", "Reg. Date", "Defect / Notes"]],
      body: totalBikes === 0
        ? emptyBody(8, "No bikes registered in the fleet.")
        : bikes.map((b) => {
            const notes = [b.defectDescription, b.notes].filter((v) => v && String(v).trim().length > 0).join(" · ");
            return [
              b.plateNumber,
              bikeTypeLabel(b.bikeType),
              b.color ?? "—",
              bikeStatusLabel(b.status),
              b.driverId ? (data.driverMap[b.driverId] ?? "Unknown driver") : "—",
              b.garageId ? (data.garageMap?.[b.garageId] ?? "Unknown garage") : "—",
              fmtDate(b.registrationDate),
              notes || "—",
            ];
          }),
      foot: totalBikes === 0 ? [] : [[{
        content: `Totals · ${totalBikes} bike${totalBikes === 1 ? "" : "s"}   ·   ${goodBikes} good   ·   ${issueBikes} need attention`,
        colSpan: 8,
        styles: { halign: "left" as const },
      }]],
      columnStyles: {
        0: { cellWidth: 26, fontStyle: "bold", textColor: PDF_COLORS.slate900 },
        1: { cellWidth: 38 },
        2: { cellWidth: 18 },
        3: { cellWidth: 34 },
        4: { cellWidth: 42 },
        5: { cellWidth: 40 },
        6: { cellWidth: 23 },
        7: { cellWidth: "auto" },
      },
      didParseCell: (hook: CellHookData) => {
        if (hook.section !== "body" || hook.column.index !== 3) return;
        const status = String(hook.cell.raw);
        hook.cell.styles.fontStyle = "bold";
        hook.cell.styles.textColor =
          status === "Good" ? PDF_COLORS.emerald
          : status === "Needs Maintenance" ? PDF_COLORS.amber
          : status === "Has Defect" ? PDF_COLORS.red
          : PDF_COLORS.slate600;
      },
    });
    y = lastY(y + 18) + 11;
  }

  /* ── 3. Garage Summary ── */
  if (garageStats) {
    y = ensureSectionSpace(y, 40);
    y = drawSectionHeader(y, 3, "Garage Summary", `${garageStats.length} garage${garageStats.length === 1 ? "" : "s"}`);
    {
      const sumCap = garageStats.reduce((s, g) => s + (g.capacity || 0), 0);
      const sumDrivers = garageStats.reduce((s, g) => s + (g.driverCount || 0), 0);
      const sumBikes = garageStats.reduce((s, g) => s + (g.bikeCount || 0), 0);
      const sumOrders = garageStats.reduce((s, g) => s + (g.orders || 0), 0);
      const ratedGarages = garageStats.filter((g) => g.rating > 0);
      const avgGarageRating = ratedGarages.length > 0
        ? ratedGarages.reduce((s, g) => s + g.rating, 0) / ratedGarages.length
        : 0;

      autoTable(doc, {
        ...tableBase,
        startY: y,
        head: [["Garage", "Location", "Capacity", "Drivers", "Bikes", "Orders", "Avg. Rating"]],
        body: garageStats.length === 0
          ? emptyBody(7, "No garage data available.")
          : garageStats.map((g) => [
              g.name,
              g.location,
              String(g.capacity),
              String(g.driverCount),
              String(g.bikeCount),
              String(g.orders),
              g.rating > 0 ? g.rating.toFixed(1) : "—",
            ]),
        foot: garageStats.length === 0 ? [] : [[
          { content: `Totals · ${garageStats.length} garage${garageStats.length === 1 ? "" : "s"}`, colSpan: 2 },
          String(sumCap),
          String(sumDrivers),
          String(sumBikes),
          String(sumOrders),
          avgGarageRating > 0 ? avgGarageRating.toFixed(1) : "—",
        ]],
        columnStyles: {
          0: { cellWidth: 64, fontStyle: "bold", textColor: PDF_COLORS.slate900 },
          1: { cellWidth: 80 },
          2: { cellWidth: 26, halign: "right" },
          3: { cellWidth: 26, halign: "right" },
          4: { cellWidth: 26, halign: "right" },
          5: { cellWidth: 28, halign: "right" },
          6: { cellWidth: "auto", halign: "right" },
        },
      });
      y = lastY(y + 18) + 11;
    }
  }

  /* ── 4. Attendance Records ── */
  {
    const sectionIndex = garageStats ? 4 : 3;
    y = ensureSectionSpace(y, 40);
    y = drawSectionHeader(y, sectionIndex, "Attendance Records", `${attendance.length} record${attendance.length === 1 ? "" : "s"} in period`);
    const totalAttOrders = attendance.reduce((s, r) => s + (r.ordersDelivered || 0), 0);
    const totalAttHours = attendance.reduce((s, r) => s + calcHours(r.clockIn, r.clockOut), 0);
    const avgAttRating = attendance.length > 0
      ? attendance.reduce((s, r) => s + (r.rating || 0), 0) / attendance.length
      : 0;

    autoTable(doc, {
      ...tableBase,
      startY: y,
      head: [["Driver", "Date", "Clock In", "Clock Out", "Hours", "Orders", "Rating", "Notes"]],
      body: attendance.length === 0
        ? emptyBody(8, "No attendance records found for the selected period.")
        : attendance.map((r) => [
            data.driverMap[r.driverId] ?? r.driverId,
            fmtDate(r.clockIn),
            fmtTime(r.clockIn),
            r.clockOut ? fmtTime(r.clockOut) : "Active",
            fmtHours(calcHours(r.clockIn, r.clockOut)),
            String(r.ordersDelivered ?? 0),
            r.rating > 0 ? Number(r.rating).toFixed(1) : "—",
            r.notes?.trim() || "—",
          ]),
      foot: attendance.length === 0 ? [] : [[
        { content: `Totals · ${attendance.length} record${attendance.length === 1 ? "" : "s"}`, colSpan: 4 },
        fmtHours(totalAttHours),
        String(totalAttOrders),
        avgAttRating > 0 ? avgAttRating.toFixed(1) : "—",
        "",
      ]],
      columnStyles: {
        0: { cellWidth: 52, fontStyle: "bold", textColor: PDF_COLORS.slate900 },
        1: { cellWidth: 28 },
        2: { cellWidth: 24 },
        3: { cellWidth: 26 },
        4: { cellWidth: 26, halign: "right" },
        5: { cellWidth: 24, halign: "right" },
        6: { cellWidth: 24, halign: "right" },
        7: { cellWidth: "auto" },
      },
      didParseCell: (hook: CellHookData) => {
        if (hook.section !== "body" || hook.column.index !== 3) return;
        if (String(hook.cell.raw) === "Active") {
          hook.cell.styles.textColor = PDF_COLORS.emerald;
          hook.cell.styles.fontStyle = "bold";
        }
      },
    });
  }

  /* ── Footers (all pages) ── */
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    setDraw(PDF_COLORS.slate200);
    doc.setLineWidth(0.2);
    doc.line(M, pageH - 11.5, pageW - M, pageH - 11.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    setText(PDF_COLORS.slate500);
    doc.text(`${reportTitle}  ·  ${reportSubtitle}`, M, pageH - 7);
    setText(PDF_COLORS.slate400);
    doc.text("Confidential — internal use", pageW / 2, pageH - 7, { align: "center" });
    setText(PDF_COLORS.slate500);
    doc.text(`Page ${i} of ${pages}`, pageW - M, pageH - 7, { align: "right" });
  }

  doc.save(`RiderGarage_Report_${period}_${fileStamp()}.pdf`);
}

/* ── Shared data shape ── */
export type ExportData = {
  driverStats: {
    id: string; name: string; phone: string; appId?: string; isActive: boolean;
    orders: number; hours: number; sessions: number; rating: number;
    bike?: { plateNumber: string; status: string } | undefined;
    deliveryCategoryIds?: string[];
  }[];
  bikes: {
    id: string; plateNumber: string; bikeType: string; color?: string | null;
    status: string; driverId?: string | null; garageId?: string | null;
    registrationDate?: string | null; defectDescription?: string | null; notes?: string | null;
  }[];
  garageStats?: {
    id: string; name: string; location: string; capacity: number;
    driverCount: number; bikeCount: number; orders: number; rating: number;
  }[];
  filteredRecords: {
    id: string; driverId: string; clockIn: string; clockOut?: string;
    ordersDelivered: number; rating: number; notes?: string;
  }[];
  driverMap: Record<string, string>;
  deliveryCategoryMap?: Record<string, string>;
  garageMap?: Record<string, string>;
};
