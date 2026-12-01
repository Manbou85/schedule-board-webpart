// SharePoint の値 ⇔ 予定表のデータの形 の変換(通信はしない。テストしやすいように分けている)

import {
  addDays,
  DateKey,
  ENTRY_TYPE_LABELS,
  ICompanyHoliday,
  ICrewAssignment,
  IHolidayWork,
  ILeave,
  IScheduleEntry,
  IWorker,
  normalizeCategory,
  normalizeTime,
  parseCompanyDayType,
  parseEntryType,
  parseLeaveKind
} from '../core';
import { ICrewFields, IEntryFields, IHolidayFields, IHolidayWorkFields, ILeaveFields, IWorkerFields } from './spConfig';

/** SharePoint から返ってくる1行(列名 → 値) */
export interface ISpRow {
  [field: string]: unknown;
}

const HOUR = 60 * 60 * 1000;

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/**
 * 「日付のみ」の列の値 → 'YYYY-MM-DD'。
 * SharePoint は「サイトの時刻で 0時」を世界標準時(UTC)にして返す(日本なら前の日の 15:00Z)。
 * 12時間足してから UTC の日付を取ると、時差が ±12時間以内のサイトなら正しい日付になる。
 */
export function spDateToKey(value: unknown): DateKey | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  const t = Date.parse(value);
  if (isNaN(t)) {
    return undefined;
  }
  const d = new Date(t + 12 * HOUR);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

/** サイトの時刻と世界標準時(UTC)の差(時間)。日本のサイト(+9時間・夏時間なし)の前提 */
export const SITE_UTC_OFFSET_HOURS = 9;

/**
 * 'YYYY-MM-DD' → 「日付のみ」の列に書き込む値。
 * **サイトの時刻の 0時**(日本なら前の日の 15:00Z)にする。SharePoint の画面や Power Apps で入れた行と同じ形。
 * - ver 0.9.5 までは UTC の 0時(日本時間の 9時)で書いていた。リストの画面では同じ日付に見えるが、
 *   Power Apps などで「日付 = ◯◯」と絞ると9時間ずれて出てこなかった(休暇一覧で見つかった問題)
 * - 読むとき(spDateToKey)は、前の書き方の行も今の書き方の行も同じ日付に戻る
 */
export function dateKeyToSp(key: DateKey): string {
  const t = Date.parse(key + 'T00:00:00Z') - SITE_UTC_OFFSET_HOURS * HOUR;
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * 表示する範囲(初日〜最終日)をリストから取り出すときの、日付の条件の幅。
 * 時差のずれを見込んで前後に1日広く取り、取り出したあとに正確に絞る。
 */
export function rangeBounds(start: DateKey, end: DateKey): { from: string; to: string } {
  return { from: addDays(start, -1) + 'T12:00:00Z', to: addDays(end, 1) + 'T12:00:00Z' };
}

/** OData の文字列の中で使えるように、' を '' にする */
export function escapeOData(text: string): string {
  return text.replace(/'/g, "''");
}

/**
 * リストの指定 → REST の URL の頭の部分。
 * - 'Lists/ScheduleEntries' のように / を含む → リストの URL で探す(表示名を変えても動く)
 * - それ以外 → リストの名前(タイトル)で探す
 */
export function listApiUrl(webUrl: string, listRef: string): string {
  const web = webUrl.replace(/\/+$/, '');
  const ref = listRef.trim();
  if (ref.indexOf('/') >= 0) {
    // サイトの URL からのパス(例 /sites/portal/Lists/ScheduleEntries)
    const path = web.replace(/^https?:\/\/[^/]+/, '') + '/' + ref.replace(/^\/+/, '');
    return web + "/_api/web/GetList('" + encodeURIComponent(escapeOData(path)) + "')";
  }
  return web + "/_api/web/lists/getbytitle('" + encodeURIComponent(escapeOData(ref)) + "')";
}

/**
 * 設定に入れた「サイトの URL」と「リスト」を整える。
 * リストの画面の URL(…/Lists/List/AllItems.aspx など)をそのまま貼り付けても、
 * サイトの URL(…/sites/〜)とリスト(Lists/List)に分けて使えるようにする。
 */
export function splitSiteAndList(siteUrl: string, list: string): { siteUrl: string; list: string } {
  let site = (siteUrl || '').trim().replace(/[?#].*$/, '');
  let ref = (list || '').trim();
  const m = /^(.*?)\/(Lists\/[^/]+)(\/.*)?$/i.exec(site);
  if (m) {
    site = m[1];
    if (!ref) {
      ref = m[2];
    }
  }
  // サイトのページや設定画面の URL を貼り付けたとき(…/SitePages/〜、…/_layouts/〜)
  site = site.replace(/\/(SitePages|_layouts|Shared%20Documents|Forms)(\/.*)?$/i, '').replace(/\/+$/, '');
  // リストの欄に画面の URL の続き(Lists/List/AllItems.aspx)が入っていても、Lists/List だけにする
  const lm = /(Lists\/[^/?#]+)/i.exec(ref);
  if (lm) {
    ref = lm[1];
  }
  return { siteUrl: site, list: ref };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

/** 参照列の ID は「列名+Id」で返ってくる */
export function lookupIdField(field: string): string {
  return field + 'Id';
}

/** WorkerNameList の1行 → 予定表の人。ID がない行は undefined */
export function mapWorker(row: ISpRow, f: IWorkerFields): IWorker | undefined {
  const id = num(row.Id);
  if (id === undefined) {
    return undefined;
  }
  const user = row[f.user] as { EMail?: string } | undefined;
  const email = user && typeof user.EMail === 'string' ? user.EMail.trim() : '';
  const worker: IWorker = {
    id,
    name: text(row[f.name]).trim() || text(row[f.title]).trim(),
    no: text(row[f.no]).trim(),
    department: text(row[f.department]).trim()
  };
  if (email) {
    worker.account = email;
  }
  return worker;
}

/** 行動予定リストの1行 → 予定。必要な値がそろっていない行は undefined(表示しない) */
export function mapEntry(row: ISpRow, f: IEntryFields): IScheduleEntry | undefined {
  const id = num(row.Id);
  const workerId = num(row[lookupIdField(f.worker)]);
  const entryType = parseEntryType(text(row[f.entryType]));
  const startDate = spDateToKey(row[f.startDate]);
  if (id === undefined || workerId === undefined || !entryType || !startDate) {
    return undefined;
  }
  // 区分の古い呼び方(「休み」など)は新しい呼び方にする。行き先が区分と同じ文字(ワンタップ登録の「休み」)なら行き先も
  const rawCategory = text(row[f.category]).trim();
  const category = normalizeCategory(rawCategory);
  const rawTitle = text(row[f.title]).trim();
  const entry: IScheduleEntry = {
    id,
    workerId,
    title: rawTitle === rawCategory ? category : rawTitle,
    entryType,
    category,
    startDate,
    endDate: spDateToKey(row[f.endDate]) || startDate
  };
  // リストに直接「9:30」などと入力されても、比べたり並べたりできるように「09:30」にそろえる
  const startTime = normalizeTime(text(row[f.startTime]));
  const endTime = normalizeTime(text(row[f.endTime]));
  const note = text(row[f.note]).trim();
  if (startTime) {
    entry.startTime = startTime;
  }
  if (endTime) {
    entry.endTime = endTime;
  }
  if (note) {
    entry.note = note;
  }
  return entry;
}

/** 予定 → 行動予定リストに書き込む値。空の任意項目は '' にして消す */
export function entryToSpBody(entry: Omit<IScheduleEntry, 'id'>, f: IEntryFields): ISpRow {
  const body: ISpRow = {};
  body[f.title] = entry.title;
  body[lookupIdField(f.worker)] = entry.workerId;
  body[f.entryType] = ENTRY_TYPE_LABELS[entry.entryType];
  body[f.category] = entry.category;
  body[f.startDate] = dateKeyToSp(entry.startDate);
  body[f.endDate] = dateKeyToSp(entry.entryType === 'single' ? entry.startDate : entry.endDate);
  body[f.startTime] = entry.startTime || '';
  body[f.endTime] = entry.endTime || '';
  body[f.note] = entry.note || '';
  return body;
}

/** 会社休日リストの1行 → 会社休日。日付か種別が空欄の行は undefined。名称(Title)は空欄でもよい */
export function mapHoliday(row: ISpRow, f: IHolidayFields): ICompanyHoliday | undefined {
  const date = spDateToKey(row[f.date]);
  const kindLabel = text(row[f.dayType]).trim();
  const dayType = parseCompanyDayType(kindLabel);
  if (!date || !dayType) {
    return undefined;
  }
  return { date, name: text(row[f.name]).trim(), dayType, kindLabel };
}

/** 休暇情報共有リストの1行 → 休暇。本人・日付・種類が読めない行は undefined */
export function mapLeave(row: ISpRow, f: ILeaveFields): ILeave | undefined {
  const id = num(row.Id);
  const workerId = num(row[lookupIdField(f.worker)]);
  const date = spDateToKey(row[f.date]);
  // 知らない選択肢は捨てずに other(選択肢の文字のまま札にする。ver 0.9.6)。空欄の行は出さない
  const kindLabel = text(row[f.kind]).trim();
  const kind = parseLeaveKind(kindLabel);
  if (id === undefined || workerId === undefined || !date || !kind) {
    return undefined;
  }
  const leave: ILeave = { id, workerId, date, kind };
  if (kind === 'other') {
    leave.kindLabel = kindLabel;
  }
  const remarks = text(row[f.remarks]).trim();
  if (remarks) {
    leave.remarks = remarks;
  }
  // 休みの時刻(ver 0.9.6)。'9:30'・全角も 'HH:MM' にそろえる。読めない文字(「8時」など)はそのまま入れ、札の計算で入っていないものとして扱う
  const startTime = normalizeTime(text(row[f.startTime]));
  const endTime = normalizeTime(text(row[f.endTime]));
  if (startTime) {
    leave.startTime = startTime;
  }
  if (endTime) {
    leave.endTime = endTime;
  }
  return leave;
}

/** 休日出勤情報共有リストの1行 → 休日出勤。本人・日付が読めない行は undefined */
export function mapHolidayWork(row: ISpRow, f: IHolidayWorkFields): IHolidayWork | undefined {
  const id = num(row.Id);
  const workerId = num(row[lookupIdField(f.worker)]);
  const date = spDateToKey(row[f.date]);
  if (id === undefined || workerId === undefined || !date) {
    return undefined;
  }
  const hw: IHolidayWork = { id, workerId, date, workPlace: text(row[f.workPlace]).trim() };
  const startTime = text(row[f.startTime]).trim();
  const endTime = text(row[f.endTime]).trim();
  if (startTime) {
    hw.startTime = startTime;
  }
  if (endTime) {
    hw.endTime = endTime;
  }
  return hw;
}

/** 作業員の行き先リストの1行 → 作業員の行き先。作業員・開始日が読めない行は undefined */
/**
 * 選択肢の列の値 → 文字。
 * 1つだけ選ぶ列は文字で届くが、「複数選択を許可」の列は ["山田 太郎"] や { results: [...] } で届くので、最初の1つを使う。
 */
export function choiceText(value: unknown): string {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const t = choiceText(value[i]);
      if (t) {
        return t;
      }
    }
    return '';
  }
  if (value && typeof value === 'object') {
    const v = value as { results?: unknown; Value?: unknown };
    return v.results !== undefined ? choiceText(v.results) : choiceText(v.Value);
  }
  return text(value).trim();
}

export function mapCrew(row: ISpRow, f: ICrewFields): ICrewAssignment | undefined {
  const id = num(row.Id);
  const workerName = choiceText(row[f.worker]);
  const startDate = spDateToKey(row[f.startDate]);
  if (id === undefined || !workerName || !startDate) {
    return undefined;
  }
  return {
    id,
    workerName,
    title: text(row[f.title]).trim(),
    startDate,
    endDate: spDateToKey(row[f.endDate]) || startDate
  };
}

/** 行を変換して、変換できなかった行(undefined)を除く */
export function mapRows<T>(rows: ISpRow[], map: (row: ISpRow) => T | undefined): T[] {
  const result: T[] = [];
  rows.forEach((r) => {
    const v = map(r);
    if (v !== undefined) {
      result.push(v);
    }
  });
  return result;
}
