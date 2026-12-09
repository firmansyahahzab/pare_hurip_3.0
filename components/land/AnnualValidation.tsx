"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, Pencil, ShieldCheck } from "lucide-react";
import { api, message, send } from "@/lib/land/client";
import { formatArea, MONTHS, type Land, type Region } from "@/lib/land/domain";
import styles from "./AnnualValidation.module.css";

type Props = { regions: Region[]; ready: boolean; optionsError: string; revision: number; onEdit: (row: Land) => void };
type PageData = { rows: Land[]; count: number };
type ValidationAck = {
  kode_wilayah: string; tahun: number; fingerprint: string; confirmed_at: string; confirmed_by_name: string | null;
};
type Finding = {
  year: number; region: Region; records: Land[]; total: number; median: number; mad: number;
  lower: number; upper: number; yoyChange: number | null; yoyLower: number; yoyUpper: number;
  reasons: string[]; highPriority: boolean; fingerprint: string;
};
type RobustBand = { median: number; mad: number; lower: number; upper: number };
const REF_YEARS = [2019, 2020, 2021, 2022, 2023];
const ROBUST_Z_LIMIT = 3.5;
const MAD_NORMALIZER = 1.4826;
const REFERENCE: Record<string, number[]> = {
  KAWALU: [1315, 2275, 2543, 2660, 1939], TAMANSARI: [942, 1466, 1618, 1968, 1324],
  CIBEUREUM: [1047, 1456, 1625, 1651, 1128], PURBARATU: [879, 1094, 1214, 1181, 1113],
  TAWANG: [100, 181, 185, 182, 143], CIHIDEUNG: [85, 113, 152, 124, 127],
  MANGKUBUMI: [1061, 2023, 2451, 2287, 2138], INDIHIANG: [706, 922, 904, 868, 859],
  BUNGURSARI: [939, 1436, 1212, 1435, 1769], CIPEDES: [522, 554, 567, 599, 535],
};
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function robustBand(values: number[], nonNegative = false): RobustBand {
  const center = median(values);
  const mad = median(values.map(value => Math.abs(value - center)));
  const spread = ROBUST_Z_LIMIT * MAD_NORMALIZER * mad;
  return { median: center, mad, lower: nonNegative ? Math.max(0, center - spread) : center - spread, upper: center + spread };
}

function historyFor(name: string, targetYear: number) {
  const values = REFERENCE[name.trim().toLocaleUpperCase("id-ID")];
  if (!values) return null;
  const referenceIndex = REF_YEARS.indexOf(targetYear);
  const annualSample = referenceIndex >= 0 ? values.filter((_, index) => index !== referenceIndex) : values;
  const changes = values.slice(1).map((value, index) => (value - values[index]) / values[index] * 100);
  const changeSample = referenceIndex > 0 ? changes.filter((_, index) => index !== referenceIndex - 1) : changes;
  return {
    annual: robustBand(annualSample, true),
    change: robustBand(changeSample),
    reference: referenceIndex >= 0 ? values[referenceIndex] : null,
  };
}

export default function AnnualValidation({ regions, ready, optionsError, revision, onEdit }: Props) {
  const [rows, setRows] = useState<Land[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acks, setAcks] = useState<ValidationAck[]>([]);
  const [ackLoading, setAckLoading] = useState(true);
  const [ackError, setAckError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyKey, setBusyKey] = useState("");

  useEffect(() => {
    if (!ready) { setLoading(true); return; }
    let active = true;
    setLoading(true); setError("");
    (async () => {
      const query = (page: number) => new URLSearchParams({ page: String(page), size: "50" }).toString();
      const first = await api<PageData>("/api/admin/land?" + query(1));
      const all = [...first.rows];
      for (let page = 2; page <= Math.ceil(first.count / 50); page++) {
        const result = await api<PageData>("/api/admin/land?" + query(page));
        all.push(...result.rows);
      }
      if (active) setRows(all);
    })().catch(e => { if (active) { setRows([]); setError(message(e)); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ready, revision]);

  useEffect(() => {
    if (!ready) { setAckLoading(true); return; }
    let active = true;
    setAckLoading(true); setAckError("");
    api<ValidationAck[]>("/api/admin/land/validation")
      .then(data => { if (active) setAcks(data); })
      .catch(e => { if (active) { setAcks([]); setAckError(message(e)); } })
      .finally(() => { if (active) setAckLoading(false); });
    return () => { active = false; };
  }, [ready, revision]);

  const result = useMemo(() => {
    const findings: Finding[] = [];
    const incomplete: { year: number; region: Region; count: number }[] = [];
    const noReference: { year: number; name: string }[] = [];
    let completeCount = 0;
    let assessedCount = 0;
    for (const region of regions) {
      const byYear = new Map<number, Land[]>();
      for (const row of rows) {
        if (row.kode_wilayah !== region.kode_wilayah) continue;
        const year = Number(row.periode.slice(0, 4));
        if (!byYear.has(year)) byYear.set(year, []);
        byYear.get(year)!.push(row);
      }
      const completeTotals = new Map<number, { records: Land[]; total: number }>();
      for (const [year, unsorted] of byYear) {
        const records = unsorted.sort((a, b) => a.periode.localeCompare(b.periode));
        const months = new Set(records.map(row => Number(row.periode.slice(5, 7))));
        if (months.size < 12) { incomplete.push({ year, region, count: months.size }); continue; }
        completeTotals.set(year, { records, total: records.reduce((sum, row) => sum + Number(row.luas_ha), 0) });
      }
      for (const [year, annualData] of completeTotals) {
        const { records, total } = annualData;
        completeCount++;
        const baseline = historyFor(region.nama_kecamatan, year);
        if (!baseline) { noReference.push({ year, name: region.nama_kecamatan }); continue; }
        assessedCount++;
        const reasons: string[] = [];
        const isReferenceYear = baseline.reference !== null;
        const matchesReference = baseline.reference !== null && Math.abs(total - baseline.reference) <= 0.01;
        const totalOutlier = isReferenceYear
          ? !matchesReference
          : total < baseline.annual.lower || total > baseline.annual.upper;
        if (isReferenceYear && !matchesReference) {
          reasons.push("Total berbeda dari acuan " + year + " (" + formatArea(baseline.reference) + " ha).");
          if (total < baseline.annual.lower || total > baseline.annual.upper) {
            reasons.push("Total juga berada di luar batas Median–MAD " + formatArea(baseline.annual.lower) + "–" + formatArea(baseline.annual.upper) + " ha.");
          }
        } else if (!isReferenceYear && totalOutlier) {
          reasons.push((total < baseline.annual.lower ? "Total di bawah" : "Total di atas") + " batas adaptif Median–MAD " + formatArea(baseline.annual.lower) + "–" + formatArea(baseline.annual.upper) + " ha.");
        }
        const previous = completeTotals.get(year - 1);
        const yoyChange = year > REF_YEARS[0] && previous && previous.total > 0 ? (total - previous.total) / previous.total * 100 : null;
        const yoyOutlier = yoyChange !== null && !matchesReference
          && (yoyChange < baseline.change.lower || yoyChange > baseline.change.upper);
        if (yoyOutlier && yoyChange !== null) {
          reasons.push("Perubahan YoY " + (yoyChange > 0 ? "+" : "") + yoyChange.toFixed(1) + "% di luar pola historis " + baseline.change.lower.toFixed(1) + "% sampai " + baseline.change.upper.toFixed(1) + "%.");
        }
        if (reasons.length) {
          const fingerprint = JSON.stringify({
            algorithm: "median-mad-yoy-v1", records: records.map(row => [row.periode, Number(row.luas_ha)]),
            annual: [baseline.annual.median, baseline.annual.mad, baseline.annual.lower, baseline.annual.upper],
            change: [baseline.change.median, baseline.change.mad, baseline.change.lower, baseline.change.upper],
          });
          findings.push({
            year, region, records, total, median: baseline.annual.median, mad: baseline.annual.mad,
            lower: baseline.annual.lower, upper: baseline.annual.upper, yoyChange,
            yoyLower: baseline.change.lower, yoyUpper: baseline.change.upper, reasons,
            highPriority: totalOutlier && yoyOutlier, fingerprint,
          });
        }
      }
    }
    findings.sort((a, b) => b.year - a.year || a.region.nama_kecamatan.localeCompare(b.region.nama_kecamatan, "id"));
    incomplete.sort((a, b) => b.year - a.year || a.region.nama_kecamatan.localeCompare(b.region.nama_kecamatan, "id"));
    return { findings, incomplete, noReference, completeCount, assessedCount };
  }, [rows, regions]);

  const ackByKey = new Map(acks.map(ack => [`${ack.kode_wilayah}|${ack.tahun}`, ack]));
  const pendingFindings = result.findings.filter(item => ackByKey.get(`${item.region.kode_wilayah}|${item.year}`)?.fingerprint !== item.fingerprint);
  const yearsToReview = [...new Set(pendingFindings.map(item => item.year))];

  async function confirm(item: Finding) {
    const key = `${item.region.kode_wilayah}|${item.year}`;
    setBusyKey(key); setActionError("");
    try {
      const saved = await send<ValidationAck>("/api/admin/land/validation", "POST", {
        kode_wilayah: item.region.kode_wilayah, tahun: item.year, fingerprint: item.fingerprint,
      });
      setAcks(current => [...current.filter(ack => `${ack.kode_wilayah}|${ack.tahun}` !== key), saved]);
    } catch (e) { setActionError(message(e)); }
    finally { setBusyKey(""); }
  }

  const localDate = (value: string) => new Date(value).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });
  return <section className="ph-panel" aria-labelledby="annual-validation-title">
    <div className={styles.heading}>
      <div className={styles.title}><span className={styles.titleIcon}><ShieldCheck size={20} /></span><div><h3 id="annual-validation-title">Validasi Tahunan</h3><p>Median–MAD untuk total tahunan, dipadukan dengan perubahan YoY.</p></div></div>
      <span className={styles.algorithmTag}>Median–MAD + YoY</span>
    </div>
    {optionsError ? <div className="ph-error" role="alert">Referensi kecamatan belum dapat dimuat: {optionsError}</div>
      : loading || ackLoading || !ready ? <div className={styles.loading} role="status"><Loader2 className="size-5 animate-spin" />Memeriksa data tahunan…</div>
        : error ? <div className="ph-error" role="alert">Validasi belum dapat dimuat: {error}</div>
          : <>
            {ackError && <div className="ph-error" role="alert">Status konfirmasi belum dapat dimuat: {ackError}. Coba muat ulang halaman agar status tidak keliru.</div>}
            {actionError && <div className="ph-error" role="alert">Perubahan status belum tersimpan: {actionError}</div>}
            <div className={styles.summary}>
              <div className={styles.summaryItem}>
                <span className={pendingFindings.length ? styles.warningIcon : styles.okIcon}>{pendingFindings.length ? <AlertTriangle size={19} /> : <CheckCircle2 size={19} />}</span>
                <div><strong>{pendingFindings.length ? yearsToReview.length + " tahun perlu ditinjau" : result.findings.length ? "Tidak ada temuan terbuka" : result.assessedCount ? "Tidak ada penyimpangan" : result.completeCount ? "Acuan belum tersedia" : "Belum ada data lengkap"}</strong>
                  <span>{pendingFindings.length ? pendingFindings.length + " kecamatan perlu diperiksa" : result.findings.length ? "Tidak ada data yang perlu ditinjau saat ini" : result.assessedCount ? result.assessedCount + " data kecamatan-tahun sudah diperiksa" : result.completeCount ? "Belum ada kecocokan dengan acuan historis" : "Pemeriksaan aktif setelah bulan 1–12 tercatat"}</span>
                </div>
              </div>
              <div className={styles.summaryItem}>
                <span className={styles.incompleteIcon}>{result.incomplete.length}</span>
                <div><strong>Belum lengkap</strong><span>kecamatan-tahun</span></div>
              </div>
            </div>
            {yearsToReview.length > 0 ? <div className={styles.yearList}>{yearsToReview.map((year, index) => {
              const yearFindings = pendingFindings.filter(item => item.year === year);
              return <details className={styles.yearGroup} key={year} open={index === 0}>
                <summary className={styles.yearSummary}><span className={styles.yearName}>Tahun {year}</span><span className={styles.issueCount}>{yearFindings.length} temuan</span><ChevronDown size={17} className={styles.chevron} /></summary>
                <div className={styles.findings}>{yearFindings.map(item => {
                  const key = `${item.region.kode_wilayah}|${item.year}`;
                  const staleAck = ackByKey.get(key);
                  return <article className={styles.finding} key={item.region.kode_wilayah}>
                    <div className={styles.findingTop}><div><h4>{item.region.nama_kecamatan}</h4><span>Total tahunan <strong>{formatArea(item.total)} ha</strong></span></div><span className={item.highPriority ? styles.highPriority : styles.reason}>{item.highPriority ? "Penyimpangan total dan YoY" : "Perlu ditinjau"}</span></div>
                    {staleAck && <p className={styles.staleNote}>Data berubah setelah konfirmasi sebelumnya ({localDate(staleAck.confirmed_at)}). Periksa kembali data ini.</p>}
                    <ul className={styles.reasons}>{item.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
                    <p className={styles.benchmark}>Median {formatArea(item.median)} ha <span>·</span> MAD {formatArea(item.mad)} ha <span>·</span> Batas {formatArea(item.lower)}–{formatArea(item.upper)} ha</p>
                    <p className={styles.benchmark}>{item.yoyChange === null ? "YoY belum dihitung: data tahun sebelumnya belum lengkap." : "Perubahan YoY " + (item.yoyChange > 0 ? "+" : "") + item.yoyChange.toFixed(1) + "% · batas historis " + item.yoyLower.toFixed(1) + "% sampai " + item.yoyUpper.toFixed(1) + "%"}</p>
                    <details className={styles.monthDetails}><summary>Lihat 12 data bulanan untuk memilih edit</summary>
                      <ul className={styles.monthList}>{item.records.map(row => <li key={row.id}><span>{MONTHS[Number(row.periode.slice(5, 7)) - 1]}</span><strong>{formatArea(row.luas_ha)} ha</strong><button className="ph-btn" aria-label={"Edit " + item.region.nama_kecamatan + " " + MONTHS[Number(row.periode.slice(5, 7)) - 1] + " " + item.year} onClick={() => onEdit(row)}><Pencil size={14} />Edit</button></li>)}</ul>
                    </details>
                    <div className={styles.confirmArea}><p>Jika sudah diperiksa dan memang benar terjadi, tandai anomali ini selesai. Nilai data tidak akan diubah.</p><button className="ph-btn ph-btn-primary" disabled={busyKey === key || Boolean(ackError)} onClick={() => confirm(item)}>{busyKey === key ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 size={16} />}Konfirmasi anomali benar terjadi</button></div>
                  </article>;
                })}</div>
              </details>;
            })}</div> : <div className={styles.empty}><CheckCircle2 size={20} /><span>{result.findings.length ? "Tidak ada temuan terbuka yang perlu ditinjau." : "Belum ada data lengkap yang perlu dikoreksi dengan metode ini."}</span></div>}
            {result.incomplete.length > 0 && <details className={styles.incomplete}><summary>Lihat kecamatan-tahun yang belum lengkap <span>{result.incomplete.length}</span><ChevronDown size={16} className={styles.chevron} /></summary><ul>{result.incomplete.map(item => <li key={item.year + "-" + item.region.kode_wilayah}><strong>{item.region.nama_kecamatan}</strong><span>Tahun {item.year} · {item.count}/12 bulan</span></li>)}</ul></details>}
            {result.noReference.length > 0 && <p className={styles.note}>Acuan 2019–2023 tidak tersedia untuk: {[...new Set(result.noReference.map(item => item.name))].join(", ")}.</p>}
            <p className={styles.note}>Batas Median–MAD menggunakan 3,5 × 1,4826 × MAD. Data tahun 2019–2023 dicocokkan dengan nilai acuan tahun yang sama; perubahan YoY dibandingkan dengan perubahan historis per kecamatan. Peringatan perlu ditinjau dan tidak otomatis berarti data salah. Jika ditandai sebagai kejadian benar, statusnya tersimpan sampai data tahun tersebut berubah.</p>
          </>}
  </section>;
}
