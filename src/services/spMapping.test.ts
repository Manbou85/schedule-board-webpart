import { SP_FIELDS } from './spConfig';
import {
  dateKeyToSp,
  entryToSpBody,
  escapeOData,
  listApiUrl,
  mapEntry,
  choiceText,
  splitSiteAndList,
  mapCrew,
  mapHoliday,
  mapHolidayWork,
  mapLeave,
  mapRows,
  mapWorker,
  rangeBounds,
  spDateToKey
} from './spMapping';

describe('「日付のみ」の列の読み書き', () => {
  it('日本のサイト(前の日の 15:00Z で返る)でも正しい日付になる', () => {
    expect(spDateToKey('2026-11-16T15:00:00Z')).toBe('2026-11-17');
    expect(spDateToKey('2026-12-31T15:00:00Z')).toBe('2027-01-01');
  });

  it('UTC のサイトや、アメリカのサイトでも正しい日付になる', () => {
    expect(spDateToKey('2026-11-17T00:00:00Z')).toBe('2026-11-17');
    expect(spDateToKey('2026-11-17T05:00:00Z')).toBe('2026-11-17');
  });

  it('値がないときは undefined', () => {
    expect(spDateToKey(undefined)).toBeUndefined();
    expect(spDateToKey('')).toBeUndefined();
    expect(spDateToKey('abc')).toBeUndefined();
  });

  it('書き込むときはサイトの時刻(日本)の0時にする(SharePoint の画面で入れた行と同じ形)', () => {
    expect(dateKeyToSp('2026-11-17')).toBe('2026-11-16T15:00:00Z');
    expect(dateKeyToSp('2026-12-01')).toBe('2026-11-30T15:00:00Z');
    expect(dateKeyToSp('2027-01-01')).toBe('2026-12-31T15:00:00Z');
    expect(dateKeyToSp('2028-03-01')).toBe('2028-02-29T15:00:00Z');
  });

  it('書いた値を読むと同じ日付に戻る。前の書き方(UTC の0時)の行も同じ日付で読める', () => {
    ['2026-11-17', '2026-12-01', '2027-01-01', '2028-02-29'].forEach((key) => {
      expect(spDateToKey(dateKeyToSp(key))).toBe(key);
      expect(spDateToKey(key + 'T00:00:00Z')).toBe(key);
    });
  });

  it('書いた値は、取り出す範囲(前後に1日広い)の中に入る', () => {
    const { from, to } = rangeBounds('2026-11-16', '2026-11-22');
    expect(dateKeyToSp('2026-11-16') >= from).toBe(true);
    expect(dateKeyToSp('2026-11-22') <= to).toBe(true);
  });

  it('取り出す範囲は前後に1日広く取る', () => {
    expect(rangeBounds('2026-11-16', '2026-11-22')).toEqual({
      from: '2026-11-15T12:00:00Z',
      to: '2026-11-23T12:00:00Z'
    });
  });
});

describe('リストの URL', () => {
  it('名前で指定したときはタイトルで探す(\' は \'\' にする)', () => {
    expect(listApiUrl('https://contoso.sharepoint.com/sites/portal/', 'WorkerNameList')).toBe(
      "https://contoso.sharepoint.com/sites/portal/_api/web/lists/getbytitle('WorkerNameList')"
    );
    expect(escapeOData("O'Neil")).toBe("O''Neil");
  });

  it('Lists/〜 で指定したときは URL で探す(表示名を変えても動く)', () => {
    expect(listApiUrl('https://contoso.sharepoint.com/sites/portal', 'Lists/ScheduleEntries')).toBe(
      "https://contoso.sharepoint.com/sites/portal/_api/web/GetList('" +
        encodeURIComponent('/sites/portal/Lists/ScheduleEntries') +
        "')"
    );
  });
});

describe('リストの行 → 予定表のデータ', () => {
  it('対象者:表示名が空ならタイトル。M365User が空ならアカウントなし', () => {
    const f = SP_FIELDS.workers;
    expect(
      mapWorker({ Id: 1, Title: '山田 太郎', WorkerName: '', No_x002e_: '0201', Department: '総務部', M365User: { EMail: 'yamada@example.com ' } }, f)
    ).toEqual({ id: 1, name: '山田 太郎', no: '0201', department: '総務部', account: 'yamada@example.com' });
    expect(mapWorker({ Id: 2, Title: 'x', WorkerName: '鈴木', Department: '建築部' }, f)).toEqual({
      id: 2,
      name: '鈴木',
      no: '',
      department: '建築部'
    });
    expect(mapWorker({ Title: 'IDなし' }, f)).toBeUndefined();
  });

  it('行動予定:期間・単発、時刻・メモ。終了日がなければ開始日', () => {
    const f = SP_FIELDS.entries;
    expect(
      mapEntry(
        {
          Id: 10,
          WorkerId: 1,
          Title: ' A現場 ',
          EntryType: '期間',
          Category: '現場',
          StartDate: '2026-10-31T15:00:00Z',
          EndDate: '2026-11-29T15:00:00Z',
          StartTime: '08:00',
          EndTime: '',
          Note: '朝礼あり'
        },
        f
      )
    ).toEqual({
      id: 10,
      workerId: 1,
      title: 'A現場',
      entryType: 'period',
      category: '現場',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      startTime: '08:00',
      note: '朝礼あり'
    });
    expect(mapEntry({ Id: 11, WorkerId: 1, Title: '本社', EntryType: '単発', Category: '在社', StartDate: '2026-11-16T15:00:00Z' }, f)).toEqual({
      id: 11,
      workerId: 1,
      title: '本社',
      entryType: 'single',
      category: '在社',
      startDate: '2026-11-17',
      endDate: '2026-11-17'
    });
  });

  it('行動予定:前に登録した区分「休み」は「休暇」として読む(行き先が「休み」なら行き先も)', () => {
    const f = SP_FIELDS.entries;
    const base = { Id: 12, WorkerId: 1, EntryType: '単発', Category: '休み', StartDate: '2026-11-16T15:00:00Z' };
    const quick = mapEntry({ ...base, Title: '休み' }, f);
    expect(quick && quick.category).toBe('休暇');
    expect(quick && quick.title).toBe('休暇');
    // 行き先に別の文字が入っていれば、そのまま
    const other = mapEntry({ ...base, Title: '通院' }, f);
    expect(other && other.category).toBe('休暇');
    expect(other && other.title).toBe('通院');
  });

  it('行動予定:担当者・種別・開始日が読めない行は出さない', () => {
    const f = SP_FIELDS.entries;
    const rows = [
      { Id: 1, WorkerId: 1, EntryType: '単発', StartDate: '2026-11-16T15:00:00Z' },
      { Id: 2, EntryType: '単発', StartDate: '2026-11-16T15:00:00Z' },
      { Id: 3, WorkerId: 1, EntryType: '???', StartDate: '2026-11-16T15:00:00Z' },
      { Id: 4, WorkerId: 1, EntryType: '単発' }
    ];
    expect(mapRows(rows, (r) => mapEntry(r, f)).map((e) => e.id)).toEqual([1]);
  });

  it('サイトの URL とリスト:リストの画面の URL を貼り付けても分けて使える', () => {
    const site = 'https://example.sharepoint.com/sites/team1';
    expect(splitSiteAndList(site, 'Lists/List')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site + '/', ' Lists/List ')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site + '/Lists/List/AllItems.aspx', '')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site + '/Lists/List/AllItems.aspx?viewid=x', 'Lists/List')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site, site + '/Lists/List/AllItems.aspx')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site, 'Lists/List/AllItems.aspx')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList(site + '/SitePages/Home.aspx', 'Lists/List')).toEqual({ siteUrl: site, list: 'Lists/List' });
    expect(splitSiteAndList('', '休暇情報共有リスト')).toEqual({ siteUrl: '', list: '休暇情報共有リスト' });
  });

  it('選択肢の値:1つ選択は文字、複数選択は最初の1つ', () => {
    expect(choiceText(' 山田 太郎 ')).toBe('山田 太郎');
    expect(choiceText(['山田 太郎', '佐藤 次郎'])).toBe('山田 太郎');
    expect(choiceText({ results: ['', '佐藤 次郎'] })).toBe('佐藤 次郎');
    expect(choiceText(null)).toBe('');
    expect(choiceText([])).toBe('');
  });

  it('作業員の行き先(別サイトのリスト)', () => {
    expect(
      mapCrew(
        { Id: 9, WorkerName: ' 山田 太郎 ', SiteName: '〇〇新築工事', Start: '2026-11-15T15:00:00Z', End: '2026-11-19T15:00:00Z' },
        SP_FIELDS.crew
      )
    ).toEqual({ id: 9, workerName: '山田 太郎', title: '〇〇新築工事', startDate: '2026-11-16', endDate: '2026-11-20' });
    // 終了日がなければ開始日と同じ。作業員か開始日がない行は使わない
    expect(mapCrew({ Id: 1, WorkerName: '山田 太郎', SiteName: 'x', Start: '2026-11-15T15:00:00Z', End: null }, SP_FIELDS.crew)).toEqual({
      id: 1,
      workerName: '山田 太郎',
      title: 'x',
      startDate: '2026-11-16',
      endDate: '2026-11-16'
    });
    expect(mapCrew({ Id: 1, WorkerName: '', SiteName: 'x', Start: '2026-11-15T15:00:00Z' }, SP_FIELDS.crew)).toBeUndefined();
    // 「複数選択を許可」の列でも読める
    expect(
      mapCrew({ Id: 2, WorkerName: ['山田 太郎'], SiteName: 'x', Start: '2026-11-15T15:00:00Z', End: '2026-11-15T15:00:00Z' }, SP_FIELDS.crew)
    ).toEqual({ id: 2, workerName: '山田 太郎', title: 'x', startDate: '2026-11-16', endDate: '2026-11-16' });
  });

  it('会社休日・休暇・休日出勤', () => {
    expect(mapHoliday({ Title: '元日', HolidayDate: '2026-12-31T15:00:00Z', DayType: '祝日' }, SP_FIELDS.holidays)).toEqual({
      date: '2027-01-01',
      name: '元日',
      dayType: 'holiday',
      kindLabel: '祝日'
    });
    // 名称(Title)は空欄でもよい
    expect(mapHoliday({ Title: null, HolidayDate: '2026-08-12T15:00:00Z', DayType: '休業日' }, SP_FIELDS.holidays)).toEqual({
      date: '2026-08-13',
      name: '',
      dayType: 'holiday',
      kindLabel: '休業日'
    });
    expect(mapHoliday({ Title: 'x', HolidayDate: '2026-12-31T15:00:00Z', DayType: '' }, SP_FIELDS.holidays)).toBeUndefined();

    expect(
      mapLeave({ Id: 5, NameId: 3, Date: '2026-11-16T15:00:00Z', AcquisitionTime: '午後', Remarks: '13:00から' }, SP_FIELDS.leaves)
    ).toEqual({ id: 5, workerId: 3, date: '2026-11-17', kind: 'afternoon', remarks: '13:00から' });
    expect(mapLeave({ Id: 6, NameId: 3, Date: '2026-11-16T15:00:00Z', AcquisitionTime: '' }, SP_FIELDS.leaves)).toBeUndefined();
    // 休みの時刻(ver 0.9.6):'9:30'・全角は 'HH:MM' にそろえる。空なら入れない
    expect(
      mapLeave(
        { Id: 7, NameId: 3, Date: '2026-11-16T15:00:00Z', AcquisitionTime: '遅刻', StartTime: '8:00', EndTime: '9:30' },
        SP_FIELDS.leaves
      )
    ).toEqual({ id: 7, workerId: 3, date: '2026-11-17', kind: 'late', startTime: '08:00', endTime: '09:30' });
    expect(
      mapLeave({ Id: 8, NameId: 3, Date: '2026-11-16T15:00:00Z', AcquisitionTime: '早退', StartTime: '', EndTime: null }, SP_FIELDS.leaves)
    ).toEqual({ id: 8, workerId: 3, date: '2026-11-17', kind: 'early' });
    // 知らない選択肢は捨てずに other(選択肢の文字を残す)
    expect(
      mapLeave({ Id: 9, NameId: 3, Date: '2026-11-16T15:00:00Z', AcquisitionTime: '時間休', StartTime: '14:00', EndTime: '16:00' }, SP_FIELDS.leaves)
    ).toEqual({ id: 9, workerId: 3, date: '2026-11-17', kind: 'other', kindLabel: '時間休', startTime: '14:00', endTime: '16:00' });

    expect(
      mapHolidayWork(
        { Id: 7, NameId: 3, Date: '2026-11-20T15:00:00Z', StartTime: '08:00', EndTime: '17:30', WorkPlace: '本社' },
        SP_FIELDS.holidayWorks
      )
    ).toEqual({ id: 7, workerId: 3, date: '2026-11-21', workPlace: '本社', startTime: '08:00', endTime: '17:30' });
  });
});

describe('予定 → リストに書き込む値', () => {
  it('種別は日本語の選択肢、日付は正午、空の任意項目は空文字(消す)', () => {
    expect(
      entryToSpBody(
        { workerId: 3, title: '本社', entryType: 'single', category: '在社', startDate: '2026-11-17', endDate: '2026-11-30' },
        SP_FIELDS.entries
      )
    ).toEqual({
      Title: '本社',
      WorkerId: 3,
      EntryType: '単発',
      Category: '在社',
      StartDate: '2026-11-16T15:00:00Z',
      EndDate: '2026-11-16T15:00:00Z',
      StartTime: '',
      EndTime: '',
      Note: ''
    });
  });
});
