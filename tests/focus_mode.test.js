/**
 * コレクション機能（collections/activeCollectionId）と旧フォーカスモードからの移行のユニットテスト
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractCode, setupTestEnvironment } from './test-utils.js';

setupTestEnvironment();

const parseDateCode  = extractCode('function parseDateString(', '\nfunction ');
const memorialCode   = extractCode('// --- Memorial Tag Logic ---', '// --- Tag Logic ---');
const tagLogicCode   = extractCode('// --- Tag Logic ---', '// --- Tag UI ---');
const settingsCode   = extractCode('function loadSettings()', '\nfunction showToast(');
const collectionCode      = extractCode('// --- Collection Logic ---', '// --- Memorial Tag Logic ---');

// ---------- マイグレーション: group / activeFilter ----------

const DEFAULT_SETTINGS_BASE = {
    startOfWeek: 0,
    monthCount: 2,
    layoutDirection: 'row',
    oshiList: [],
    event_types: [
        { id: 'bday', label: '誕生日', icon: 'cake' },
        { id: 'debut', label: 'デビュー記念日', icon: 'star' },
    ],
    mediaMode: 'single',
    mediaPosition: 'top',
    mediaSize: null,
    mediaIntervalPreset: '1m',
    lastActiveInterval: '1m',
    layoutMode: 'smart',
    immersiveMode: false,
    localImageOrder: [],
    tags: [],
    localImageMeta: {},
    memorialDisplayMode: 'preferred',
    imageCompressMode: 'standard',
    activeFilter: null,
    collections: [],
    activeCollectionId: null,
    activeCollectionGroup: null,
};

const STORAGE_KEY = 'oshikoyo_settings';

function makeLoadSettings(savedData) {
    const mockLocalStorage = {
        getItem: vi.fn().mockReturnValue(savedData ? JSON.stringify(savedData) : null),
        setItem: vi.fn(),
    };
    const code = `
        const STORAGE_KEY = '${STORAGE_KEY}';
        const INIT_KEY = 'oshikoyo_initialized';
        let storageWasCleared = false;
        const DEFAULT_SETTINGS = ${JSON.stringify(DEFAULT_SETTINGS_BASE)};
        let appSettings = { ...DEFAULT_SETTINGS };
        const localStorage = mockLS;
        ${collectionCode}
        ${settingsCode}
        return { loadSettings, getAppSettings: () => appSettings };
    `;
    return new Function('mockLS', code)(mockLocalStorage);
}

describe('loadSettings マイグレーション — group / activeFilter', () => {
    it('groupフィールドがないoshiに "" を付与する', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ name: 'A', color: '#fff', memorial_dates: [], tags: [] }],
        });
        loadSettings();
        expect(getAppSettings().oshiList[0].group).toBe('');
    });

    it('既存のgroupがある場合はそのまま保持する', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ name: 'A', color: '#fff', memorial_dates: [], tags: [], group: 'グループA' }],
        });
        loadSettings();
        expect(getAppSettings().oshiList[0].group).toBe('グループA');
    });

    it('activeFilterがないデータにnullを付与する', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [],
        });
        loadSettings();
        expect(getAppSettings().activeFilter).toBeNull();
    });

    it('activeFilterが不正な型（数値）の場合nullに上書きする', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [],
            activeFilter: 42,
        });
        loadSettings();
        expect(getAppSettings().activeFilter).toBeNull();
    });

    it('activeFilterが文字列の場合そのまま保持する', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [],
            activeFilter: 'グループB',
        });
        loadSettings();
        expect(getAppSettings().activeFilter).toBe('グループB');
    });

    it('activeCollectionGroup がコレクション内に実在するグループなら保持される', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
            activeCollectionGroup: '組織A',
        });
        loadSettings();
        expect(getAppSettings().activeCollectionGroup).toBe('組織A');
    });

    it('activeCollectionGroup がコレクション内に存在しないグループなら null に戻す', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
            activeCollectionGroup: '組織Z',
        });
        loadSettings();
        expect(getAppSettings().activeCollectionGroup).toBeNull();
    });

    it('コレクション未選択なら activeCollectionGroup は null に戻す', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: null,
            activeCollectionGroup: '組織A',
        });
        loadSettings();
        expect(getAppSettings().activeCollectionGroup).toBeNull();
    });

    it('activeCollectionGroup がない古いデータでは null になる', () => {
        const { loadSettings, getAppSettings } = makeLoadSettings({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        loadSettings();
        expect(getAppSettings().activeCollectionGroup).toBeNull();
    });
});

// ---------- getEffectiveImagePool (コレクションフィルター) ----------

function makeFocusMode(mockAppSettings) {
    const code = `
        ${parseDateCode}
        ${tagLogicCode}
        ${collectionCode}
        ${memorialCode}
        return { getTodayMemorialOshis, getEffectiveImagePool, getActiveCollection, getCollectionTagSet };
    `;
    return new Function('appSettings', code)(mockAppSettings);
}

describe('getEffectiveImagePool — コレクションフィルター', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it('activeCollectionId=null の場合は既存挙動と変わらない（全pool）', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: [], memorial_dates: [] }],
            localImageMeta: {},
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: null,
        });
        expect(getEffectiveImagePool([1, 2, 3])).toEqual([1, 2, 3]);
    });

    it('コレクション選択中・タグ一致画像あり → 絞り込まれる', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const meta = {
            1: { tags: ['A'] },
            2: { tags: ['B'] },
        };
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [
                { id: 'os1', name: 'A', tags: [], memorial_dates: [] },
                { id: 'os2', name: 'B', tags: [], memorial_dates: [] },
            ],
            localImageMeta: meta,
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1]);
    });

    it('コレクション選択中・一致画像なし → フォールバックで全pool', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const meta = {
            1: { tags: ['X'] },
            2: { tags: ['Y'] },
        };
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: [], memorial_dates: [] }],
            localImageMeta: meta,
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1, 2]);
    });

    it('存在しないコレクションIDを指している場合は絞り込みを行わない', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: [], memorial_dates: [] }],
            localImageMeta: { 1: { tags: ['A'] }, 2: { tags: ['B'] } },
            collections: [],
            activeCollectionId: 'co_missing',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1, 2]);
    });

    it('推しのタグ経由でも一致する（推し名以外）', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: ['ライブ'], memorial_dates: [] }],
            localImageMeta: { 1: { tags: ['ライブ'] }, 2: { tags: ['B'] } },
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1]);
    });

    it('記念日ロジックが先に適用され、コレクションフィルターが後絞りする', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const oshiA = { id: 'os1', name: 'A', tags: [], memorial_dates: [{ date: '3/21', is_annual: true }] };
        const oshiB = { id: 'os2', name: 'B', tags: [], memorial_dates: [{ date: '3/21', is_annual: true }] };
        const meta = {
            1: { tags: ['A'] },  // コレクション内
            2: { tags: ['B'] },  // コレクション外
            3: { tags: ['C'] },  // 無関係
        };
        // exclusiveで記念日プールは[1,2]、さらにコレクションフィルターで[1]
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [oshiA, oshiB], localImageMeta: meta,
            memorialDisplayMode: 'exclusive',
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2, 3])).toEqual([1]);
    });

    it('コレクション名だけをタグ付けした画像もコレクションフィルターに一致する', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '', memorial_dates: [] }],
            localImageMeta: { 1: { tags: ['T1'] }, 2: { tags: ['X'] } },
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1]);
    });

    it('グループ名だけをタグ付けした画像もコレクションフィルターに一致する', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode({
            oshiList: [{ id: 'os1', name: 'A', tags: [], group: '組織A', memorial_dates: [] }],
            localImageMeta: { 1: { tags: ['組織A'] }, 2: { tags: ['X'] } },
            collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
        });
        expect(getEffectiveImagePool([1, 2])).toEqual([1]);
    });
});

// ---------- getEffectiveImagePool (グループフィルター) ----------

describe('getEffectiveImagePool — グループフィルター', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    const baseSettings = (overrides = {}) => ({
        oshiList: [
            { id: 'os1', name: 'アリス', tags: [], group: '組織A', memorial_dates: [] },
            { id: 'os2', name: 'ボブ', tags: [], group: '組織B', memorial_dates: [] },
            { id: 'os3', name: 'キャロル', tags: [], group: '組織A', memorial_dates: [] },
        ],
        localImageMeta: {
            1: { tags: ['アリス'] },   // 組織A の推し
            2: { tags: ['ボブ'] },     // 組織B の推し
            3: { tags: ['組織A'] },    // グループ名タグ
            4: { tags: ['作品X'] },    // コレクション名タグ（グループには属さない）
            5: { tags: ['無関係'] },
        },
        collections: [{ id: 'co1', name: '作品X', color: '#f472b6', oshiIds: ['os1', 'os2', 'os3'] }],
        activeCollectionId: 'co1',
        activeCollectionGroup: null,
        ...overrides,
    });

    it('グループ未選択ならコレクションフィルターのみが働く', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode(baseSettings());
        expect(getEffectiveImagePool([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4]);
    });

    it('グループ選択中はそのグループの推しとグループ名タグの画像に絞る', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode(baseSettings({ activeCollectionGroup: '組織A' }));
        // 画像4（コレクション名タグのみ）はグループ絞り込みで除外される
        expect(getEffectiveImagePool([1, 2, 3, 4, 5])).toEqual([1, 3]);
    });

    it('グループに一致する画像がなければグループフィルターだけ無視する', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const settings = baseSettings({ activeCollectionGroup: '組織B' });
        settings.localImageMeta = {
            1: { tags: ['アリス'] },
            4: { tags: ['作品X'] },
        };
        const { getEffectiveImagePool } = makeFocusMode(settings);
        // コレクションフィルター結果 [1, 4] にフォールバックする
        expect(getEffectiveImagePool([1, 4])).toEqual([1, 4]);
    });

    it('コレクション未選択ならグループが設定されていても絞り込まない', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode(baseSettings({
            activeCollectionId: null,
            activeCollectionGroup: '組織A',
        }));
        expect(getEffectiveImagePool([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4, 5]);
    });

    it('コレクション内に存在しないグループが設定されていても絞り込まない', () => {
        vi.setSystemTime(new Date('2026-03-21'));
        const { getEffectiveImagePool } = makeFocusMode(baseSettings({ activeCollectionGroup: '組織Z' }));
        expect(getEffectiveImagePool([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4]);
    });
});
