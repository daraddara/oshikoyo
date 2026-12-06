/**
 * コレクション機能（推しをまとめたデータセット）のユニットテスト
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { extractCode, setupTestEnvironment } from './test-utils.js';

setupTestEnvironment();

const collectionCode = extractCode('// --- Collection Logic ---', '// --- Memorial Tag Logic ---');
const tagLogicCode = extractCode('// --- Tag Logic ---', '// --- Tag UI ---');
const collectionIoCode = extractCode('// --- Collection Export / Import ---', '// --- Oshi Export ---');

/**
 * コレクションの書き出し・取り込みロジックをテスト用に生成する。
 * @param {Object} mockAppSettings - appSettings のモック
 * @returns {Object} コレクション入出力関連関数
 */
function makeCollectionIo(mockAppSettings) {
    const code = `
        const DEFAULT_SETTINGS = { event_types: [
            { id: 'bday', label: '誕生日', icon: 'cake' },
            { id: 'debut', label: 'デビュー記念日', icon: 'star' },
        ] };
        ${tagLogicCode}
        ${collectionCode}
        ${collectionIoCode}
        return { buildCollectionExportData, importCollectionPackage, sanitizeFileName };
    `;
    return new Function('appSettings', code)(mockAppSettings);
}

/**
 * コレクションロジックをテスト用に生成する。
 * @param {Object} mockAppSettings - appSettings のモック
 * @returns {Object} コレクション関連関数
 */
function makeCollectionLogic(mockAppSettings) {
    const code = `
        ${tagLogicCode}
        ${collectionCode}
        return {
            generateEntityId, ensureOshiIds, normalizeCollections, getCollections, getActiveCollection,
            isOshiInCollection, getCollectionOshis, getCollectionGroups, getActiveCollectionGroup,
            getCollectionTagSet, getCollectionGroupTagSet, getVisibleOshiList,
            getCollectionIdsForOshi, setCollectionsForOshi, removeOshiFromCollections,
            getUniqueCollectionName, computeCollectionStorage, formatBytes,
            assignOshisToCollection,
            COLLECTION_DEFAULT_COLOR, COLLECTION_NAME_MAX,
        };
    `;
    return new Function('appSettings', code)(mockAppSettings);
}

// ---------- ensureOshiIds ----------

describe('ensureOshiIds', () => {
    it('id がない推しに一意な id を採番する', () => {
        const { ensureOshiIds } = makeCollectionLogic({});
        const result = ensureOshiIds([{ name: 'A' }, { name: 'B' }]);
        expect(result[0].id).toMatch(/^os_/);
        expect(result[1].id).toMatch(/^os_/);
        expect(result[0].id).not.toBe(result[1].id);
    });

    it('既存の id はそのまま保持する', () => {
        const { ensureOshiIds } = makeCollectionLogic({});
        const result = ensureOshiIds([{ id: 'os_keep', name: 'A' }]);
        expect(result[0].id).toBe('os_keep');
    });

    it('id が重複している場合は後続を再採番する', () => {
        const { ensureOshiIds } = makeCollectionLogic({});
        const result = ensureOshiIds([{ id: 'dup', name: 'A' }, { id: 'dup', name: 'B' }]);
        expect(result[0].id).toBe('dup');
        expect(result[1].id).not.toBe('dup');
    });

    it('空配列・undefined を渡しても落ちない', () => {
        const { ensureOshiIds } = makeCollectionLogic({});
        expect(ensureOshiIds([])).toEqual([]);
        expect(ensureOshiIds(undefined)).toEqual([]);
    });
});

// ---------- normalizeCollections ----------

describe('normalizeCollections', () => {
    const oshiList = [{ id: 'os1', name: 'A' }, { id: 'os2', name: 'B' }];

    it('存在しない推しIDの参照を除去する', () => {
        const { normalizeCollections } = makeCollectionLogic({});
        const result = normalizeCollections(
            [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1', 'os_gone'] }],
            oshiList
        );
        expect(result[0].oshiIds).toEqual(['os1']);
    });

    it('名前が空のコレクションは除去する', () => {
        const { normalizeCollections } = makeCollectionLogic({});
        const result = normalizeCollections(
            [{ id: 'co1', name: '   ', oshiIds: [] }, { id: 'co2', name: 'OK', oshiIds: [] }],
            oshiList
        );
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('OK');
    });

    it('不正なカラーはデフォルトカラーに置換する', () => {
        const { normalizeCollections, COLLECTION_DEFAULT_COLOR } = makeCollectionLogic({});
        const result = normalizeCollections([{ id: 'co1', name: 'T', color: 'red', oshiIds: [] }], oshiList);
        expect(result[0].color).toBe(COLLECTION_DEFAULT_COLOR);
    });

    it('重複した推しIDを1件にまとめる', () => {
        const { normalizeCollections } = makeCollectionLogic({});
        const result = normalizeCollections(
            [{ id: 'co1', name: 'T', oshiIds: ['os1', 'os1', 'os2'] }],
            oshiList
        );
        expect(result[0].oshiIds).toEqual(['os1', 'os2']);
    });

    it('コレクションID が重複する場合は再採番する', () => {
        const { normalizeCollections } = makeCollectionLogic({});
        const result = normalizeCollections(
            [{ id: 'same', name: 'T1', oshiIds: [] }, { id: 'same', name: 'T2', oshiIds: [] }],
            oshiList
        );
        expect(result[0].id).not.toBe(result[1].id);
    });

    it('配列でない入力は空配列を返す', () => {
        const { normalizeCollections } = makeCollectionLogic({});
        expect(normalizeCollections(null, oshiList)).toEqual([]);
        expect(normalizeCollections('collections', oshiList)).toEqual([]);
    });

    it('コレクション名は最大長で切り詰められる', () => {
        const { normalizeCollections, COLLECTION_NAME_MAX } = makeCollectionLogic({});
        const result = normalizeCollections([{ id: 't', name: 'あ'.repeat(50), oshiIds: [] }], oshiList);
        expect(result[0].name).toHaveLength(COLLECTION_NAME_MAX);
    });
});

// ---------- 所属判定・絞り込み ----------

describe('コレクションによる推しの絞り込み', () => {
    let settings;

    beforeEach(() => {
        settings = {
            oshiList: [
                { id: 'os1', name: 'A', tags: ['ライブ'] },
                { id: 'os2', name: 'B', tags: [] },
                { id: 'os3', name: 'C', tags: ['衣装'] },
            ],
            collections: [
                { id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1', 'os3'] },
                { id: 'co2', name: 'T2', color: '#60a5fa', oshiIds: ['os2'] },
            ],
            activeCollectionId: null,
        };
    });

    it('activeCollectionId が null の場合 getActiveCollection は null を返す', () => {
        const { getActiveCollection } = makeCollectionLogic(settings);
        expect(getActiveCollection()).toBeNull();
    });

    it('コレクション未選択なら全推しが表示対象になる', () => {
        const { getVisibleOshiList } = makeCollectionLogic(settings);
        expect(getVisibleOshiList()).toHaveLength(3);
    });

    it('コレクション選択中は所属推しのみが表示対象になる', () => {
        settings.activeCollectionId = 'co1';
        const { getVisibleOshiList } = makeCollectionLogic(settings);
        expect(getVisibleOshiList().map(o => o.id)).toEqual(['os1', 'os3']);
    });

    it('isOshiInCollection は collection が null なら常に true', () => {
        const { isOshiInCollection } = makeCollectionLogic(settings);
        expect(isOshiInCollection({ id: 'os1' }, null)).toBe(true);
    });

    it('id を持たない推しはコレクションに所属しないと判定される', () => {
        const { isOshiInCollection } = makeCollectionLogic(settings);
        expect(isOshiInCollection({ name: 'ID無し' }, settings.collections[0])).toBe(false);
    });

    it('getCollectionTagSet はコレクション名と推し名とタグの和集合を返す', () => {
        const { getCollectionTagSet } = makeCollectionLogic(settings);
        const tags = getCollectionTagSet(settings.collections[0]);
        expect([...tags].sort()).toEqual(['T1', 'A', 'C', 'ライブ', '衣装'].sort());
    });

    it('1人の推しが複数コレクションに所属できる（多対多）', () => {
        settings.collections[1].oshiIds.push('os1');
        const { getCollectionIdsForOshi } = makeCollectionLogic(settings);
        expect(getCollectionIdsForOshi('os1').sort()).toEqual(['co1', 'co2']);
    });
});

// ---------- グループ絞り込み ----------

describe('グループ絞り込み（コレクション名・グループ名の照合キー化）', () => {
    let settings;

    beforeEach(() => {
        settings = {
            oshiList: [
                { id: 'os1', name: 'アリス', tags: ['ライブ'], group: '組織A' },
                { id: 'os2', name: 'ボブ', tags: [], group: '組織B' },
                { id: 'os3', name: 'キャロル', tags: [], group: '組織A' },
                { id: 'os4', name: 'ダン', tags: [], group: '組織C' },
                { id: 'os5', name: 'イヴ', tags: [], group: '' },
            ],
            collections: [
                { id: 'co1', name: '作品X', color: '#f472b6', oshiIds: ['os1', 'os2', 'os3', 'os5'] },
                { id: 'co2', name: '作品Y', color: '#60a5fa', oshiIds: ['os4'] },
            ],
            activeCollectionId: null,
            activeCollectionGroup: null,
        };
    });

    it('getCollectionTagSet にコレクション名と所属推しのグループ名が含まれる', () => {
        const { getCollectionTagSet } = makeCollectionLogic(settings);
        const tags = getCollectionTagSet(settings.collections[0]);
        expect(tags.has('作品X')).toBe(true);   // コレクション名
        expect(tags.has('組織A')).toBe(true);   // 所属推しのグループ
        expect(tags.has('組織B')).toBe(true);
        expect(tags.has('アリス')).toBe(true);  // 推し名
        expect(tags.has('ライブ')).toBe(true);  // 推しタグ
    });

    it('getCollectionTagSet にコレクション外の推しのグループ名は含まれない', () => {
        const { getCollectionTagSet } = makeCollectionLogic(settings);
        const tags = getCollectionTagSet(settings.collections[0]);
        expect(tags.has('組織C')).toBe(false);  // ダン（コレクション外）のグループ
        expect(tags.has('ダン')).toBe(false);
        expect(tags.has('')).toBe(false);       // 空欄グループは含めない
    });

    it('getCollectionGroups は出現順・重複なしでグループ名を返す', () => {
        const { getCollectionGroups } = makeCollectionLogic(settings);
        expect(getCollectionGroups(settings.collections[0])).toEqual(['組織A', '組織B']);
        expect(getCollectionGroups(settings.collections[1])).toEqual(['組織C']);
    });

    it('グループを持つ推しがいないコレクションでは空配列を返す', () => {
        settings.collections[0].oshiIds = ['os5'];
        const { getCollectionGroups } = makeCollectionLogic(settings);
        expect(getCollectionGroups(settings.collections[0])).toEqual([]);
    });

    it('getActiveCollectionGroup はコレクション未選択なら null を返す', () => {
        settings.activeCollectionGroup = '組織A';
        const { getActiveCollectionGroup } = makeCollectionLogic(settings);
        expect(getActiveCollectionGroup()).toBeNull();
    });

    it('getActiveCollectionGroup はコレクション内に実在するグループならその名前を返す', () => {
        settings.activeCollectionId = 'co1';
        settings.activeCollectionGroup = '組織A';
        const { getActiveCollectionGroup } = makeCollectionLogic(settings);
        expect(getActiveCollectionGroup()).toBe('組織A');
    });

    it('getActiveCollectionGroup はコレクション内に存在しないグループなら null を返す', () => {
        settings.activeCollectionId = 'co1';
        settings.activeCollectionGroup = '組織C';  // 別コレクション側のグループ
        const { getActiveCollectionGroup } = makeCollectionLogic(settings);
        expect(getActiveCollectionGroup()).toBeNull();
    });

    it('getActiveCollectionGroup は不正な型・空文字なら null を返す', () => {
        settings.activeCollectionId = 'co1';
        settings.activeCollectionGroup = 42;
        expect(makeCollectionLogic(settings).getActiveCollectionGroup()).toBeNull();
        settings.activeCollectionGroup = '';
        expect(makeCollectionLogic(settings).getActiveCollectionGroup()).toBeNull();
    });

    it('getCollectionGroupTagSet はグループ名とそのグループの推しの名前・タグを返す', () => {
        const { getCollectionGroupTagSet } = makeCollectionLogic(settings);
        const tags = getCollectionGroupTagSet(settings.collections[0], '組織A');
        expect([...tags].sort()).toEqual(['組織A', 'アリス', 'キャロル', 'ライブ'].sort());
    });

    it('getCollectionGroupTagSet はコレクション外の同グループ推しを含めない', () => {
        settings.oshiList.push({ id: 'os6', name: 'フランク', tags: [], group: '組織A' });
        const { getCollectionGroupTagSet } = makeCollectionLogic(settings);
        const tags = getCollectionGroupTagSet(settings.collections[0], '組織A');
        expect(tags.has('フランク')).toBe(false);
    });
});

// ---------- 所属の更新・削除 ----------

describe('setCollectionsForOshi / removeOshiFromCollections', () => {
    let settings;

    beforeEach(() => {
        settings = {
            oshiList: [{ id: 'os1', name: 'A' }],
            collections: [
                { id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1'] },
                { id: 'co2', name: 'T2', color: '#60a5fa', oshiIds: [] },
            ],
            activeCollectionId: null,
        };
    });

    it('チェックされたコレクションにのみ所属させる', () => {
        const { setCollectionsForOshi } = makeCollectionLogic(settings);
        setCollectionsForOshi('os1', ['co2']);
        expect(settings.collections[0].oshiIds).toEqual([]);
        expect(settings.collections[1].oshiIds).toEqual(['os1']);
    });

    it('同じコレクションに重複して追加しない', () => {
        const { setCollectionsForOshi } = makeCollectionLogic(settings);
        setCollectionsForOshi('os1', ['co1']);
        setCollectionsForOshi('os1', ['co1']);
        expect(settings.collections[0].oshiIds).toEqual(['os1']);
    });

    it('推し削除時に全コレクションの所属から取り除かれる', () => {
        settings.collections[1].oshiIds.push('os1');
        const { removeOshiFromCollections } = makeCollectionLogic(settings);
        removeOshiFromCollections('os1');
        expect(settings.collections[0].oshiIds).toEqual([]);
        expect(settings.collections[1].oshiIds).toEqual([]);
    });
});

// ---------- コレクション名の一意化 ----------

describe('getUniqueCollectionName', () => {
    it('重複しない名前はそのまま返す', () => {
        const { getUniqueCollectionName } = makeCollectionLogic({ collections: [{ id: 't', name: '既存', oshiIds: [] }] });
        expect(getUniqueCollectionName('新規')).toBe('新規');
    });

    it('重複する場合は連番を付与する', () => {
        const { getUniqueCollectionName } = makeCollectionLogic({ collections: [{ id: 't', name: '既存', oshiIds: [] }] });
        expect(getUniqueCollectionName('既存')).toBe('既存 (2)');
    });

    it('連番も重複する場合はさらに繰り上げる', () => {
        const { getUniqueCollectionName } = makeCollectionLogic({
            collections: [
                { id: 't1', name: '既存', oshiIds: [] },
                { id: 't2', name: '既存 (2)', oshiIds: [] },
            ],
        });
        expect(getUniqueCollectionName('既存')).toBe('既存 (3)');
    });
});

// ---------- コレクションの書き出しデータ ----------

describe('buildCollectionExportData', () => {
    const settings = {
        oshiList: [
            { id: 'os1', name: 'A', color: '#ff0000', tags: ['ライブ'], group: 'グループA',
              memorial_dates: [{ type_id: 'bday', date: '3/21', is_annual: true }] },
            { id: 'os2', name: 'B', color: '#00ff00', tags: [], group: '',
              memorial_dates: [{ type_id: 'ev_custom', date: '5/05', is_annual: true }] },
            { id: 'os3', name: 'C', color: '#0000ff', tags: [], group: '', memorial_dates: [] },
        ],
        collections: [{ id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1', 'os2'] }],
        activeCollectionId: null,
        event_types: [
            { id: 'bday', label: '誕生日', icon: 'cake' },
            { id: 'debut', label: 'デビュー記念日', icon: 'star' },
            { id: 'ev_custom', label: '初ライブ', icon: 'star' },
        ],
    };

    it('コレクションに所属する推しのみを含める', () => {
        const { buildCollectionExportData } = makeCollectionIo(settings);
        const data = buildCollectionExportData(settings.collections[0]);
        expect(data.oshiList.map(o => o.name)).toEqual(['A', 'B']);
    });

    it('コレクションパッケージであることを示す type と version を持つ', () => {
        const { buildCollectionExportData } = makeCollectionIo(settings);
        const data = buildCollectionExportData(settings.collections[0]);
        expect(data.type).toBe('collection_package');
        expect(data.version).toBe(1);
        expect(data.collection).toEqual({ name: 'T1', color: '#f472b6' });
    });

    it('所属推しが使用しているイベントタイプのみを含める', () => {
        const { buildCollectionExportData } = makeCollectionIo(settings);
        const data = buildCollectionExportData(settings.collections[0]);
        expect(data.event_types.map(t => t.id).sort()).toEqual(['bday', 'ev_custom']);
    });

    it('内部IDは書き出さない（取り込み先で採番するため）', () => {
        const { buildCollectionExportData } = makeCollectionIo(settings);
        const data = buildCollectionExportData(settings.collections[0]);
        expect(data.oshiList[0].id).toBeUndefined();
    });
});

describe('sanitizeFileName', () => {
    it('ファイル名に使えない文字を置換する', () => {
        const { sanitizeFileName } = makeCollectionIo({ oshiList: [], collections: [] });
        expect(sanitizeFileName('a/b:c*d?e')).toBe('a_b_c_d_e');
    });

    it('空文字はフォールバック名を返す', () => {
        const { sanitizeFileName } = makeCollectionIo({ oshiList: [], collections: [] });
        expect(sanitizeFileName('   ')).toBe('collection');
    });
});

// ---------- コレクションの取り込み（マージ） ----------

describe('importCollectionPackage', () => {
    let settings;

    beforeEach(() => {
        settings = {
            oshiList: [{ id: 'os_existing', name: '既存推し', color: '#ff0000', tags: [], group: '', memorial_dates: [] }],
            collections: [],
            tags: [],
            event_types: [
                { id: 'bday', label: '誕生日', icon: 'cake' },
                { id: 'debut', label: 'デビュー記念日', icon: 'star' },
            ],
            localImageOrder: [],
            localImageMeta: {},
        };
    });

    const pkg = (overrides = {}) => ({
        version: 1, type: 'collection_package',
        collection: { name: '取り込みコレクション', color: '#60a5fa' },
        oshiList: [
            { name: '新規推し', color: '#123456', tags: ['ライブ'], group: 'G',
              memorial_dates: [{ type_id: 'bday', date: '1/01', is_annual: true }] },
        ],
        event_types: [],
        ...overrides,
    });

    it('コレクションを追加し、新規の推しを登録する', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        const result = await importCollectionPackage(pkg());
        expect(result.addedOshis).toBe(1);
        expect(result.reusedOshis).toBe(0);
        expect(settings.oshiList).toHaveLength(2);
        expect(settings.collections).toHaveLength(1);
        expect(settings.collections[0].name).toBe('取り込みコレクション');
    });

    it('同名の推しは既存を再利用してコレクションに追加する', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        const result = await importCollectionPackage(pkg({
            oshiList: [{ name: '既存推し', color: '#123456', tags: [], group: '', memorial_dates: [] }],
        }));
        expect(result.addedOshis).toBe(0);
        expect(result.reusedOshis).toBe(1);
        expect(settings.oshiList).toHaveLength(1);
        expect(settings.collections[0].oshiIds).toEqual(['os_existing']);
    });

    it('コレクション名が重複する場合は連番を付けて作成する', async () => {
        settings.collections = [{ id: 'co_x', name: '取り込みコレクション', color: '#f472b6', oshiIds: [] }];
        const { importCollectionPackage } = makeCollectionIo(settings);
        const result = await importCollectionPackage(pkg());
        expect(result.collectionName).toBe('取り込みコレクション (2)');
        expect(settings.collections).toHaveLength(2);
    });

    it('未知のイベントタイプのみをマージする', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage(pkg({
            event_types: [
                { id: 'bday', label: '誕生日（別名）', icon: 'cake' },
                { id: 'ev_new', label: '初配信', icon: 'star' },
            ],
        }));
        expect(settings.event_types).toHaveLength(3);
        expect(settings.event_types.find(t => t.id === 'bday').label).toBe('誕生日');
        expect(settings.event_types.find(t => t.id === 'ev_new').label).toBe('初配信');
    });

    it('取り込んだ推しのタグをマスタータグに登録する', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage(pkg());
        expect(settings.tags).toContain('ライブ');
    });

    it('新規の推しには一意な id が採番される', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage(pkg());
        const added = settings.oshiList.find(o => o.name === '新規推し');
        expect(added.id).toMatch(/^os_/);
        expect(settings.collections[0].oshiIds).toContain(added.id);
    });

    it('不正なカラーはデフォルト値に置換される', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage(pkg({
            collection: { name: 'T', color: 'javascript:alert(1)' },
            oshiList: [{ name: 'X', color: '<script>', tags: [], memorial_dates: [] }],
        }));
        expect(settings.collections[0].color).toBe('#f472b6');
        expect(settings.oshiList.find(o => o.name === 'X').color).toBe('#3b82f6');
    });

    it('名前のない推しは取り込まない', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        const result = await importCollectionPackage(pkg({
            oshiList: [{ name: '', color: '#123456' }, { color: '#123456' }],
        }));
        expect(result.addedOshis).toBe(0);
        expect(settings.oshiList).toHaveLength(1);
    });

    it('不正な記念日エントリは除外される', async () => {
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage(pkg({
            oshiList: [{
                name: 'Y', color: '#123456', tags: [],
                memorial_dates: [
                    { type_id: 'bday', date: '1/01', is_annual: true },
                    { type_id: 123, date: '2/02' },
                    null,
                ],
            }],
        }));
        expect(settings.oshiList.find(o => o.name === 'Y').memorial_dates).toHaveLength(1);
    });
});

// ---------- コレクション別の画像使用量集計 ----------

describe('computeCollectionStorage', () => {
    /** 専有・共有・無関係の画像が混在する構成 */
    const makeSettings = () => ({
        oshiList: [
            { id: 'os1', name: 'アリス', tags: [] },
            { id: 'os2', name: 'ボブ', tags: [] },
            { id: 'os3', name: 'キャロル', tags: ['共通'] },
        ],
        collections: [
            { id: 'co1', name: 'T1', color: '#f472b6', oshiIds: ['os1', 'os3'] },
            { id: 'co2', name: 'T2', color: '#60a5fa', oshiIds: ['os2', 'os3'] },
        ],
        activeCollectionId: null,
        localImageMeta: {
            1: { tags: ['アリス'] },      // T1 専有
            2: { tags: ['ボブ'] },        // T2 専有
            3: { tags: ['共通'] },        // T1/T2 共有（キャロル経由）
            4: { tags: ['無関係'] },      // どのコレクションにも属さない
            5: { tags: [] },              // タグなし
        },
    });

    const sizeMap = new Map([[1, 1000], [2, 2000], [3, 4000], [4, 8000], [5, 16000]]);
    const keys = [1, 2, 3, 4, 5];

    it('コレクションに一致する画像の枚数と合計容量を返す', () => {
        const settings = makeSettings();
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const stat = computeCollectionStorage(settings.collections[0], sizeMap, keys);
        expect(stat.imageCount).toBe(2);          // 画像1（専有）と画像3（共有）
        expect(stat.totalBytes).toBe(5000);
    });

    it('他コレクションと共有している画像は専有に含めない', () => {
        const settings = makeSettings();
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const stat = computeCollectionStorage(settings.collections[0], sizeMap, keys);
        expect(stat.exclusiveKeys).toEqual([1]);
        expect(stat.exclusiveBytes).toBe(1000);
    });

    it('どのコレクションにも属さない画像・タグなし画像は集計対象外', () => {
        const settings = makeSettings();
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const t1 = computeCollectionStorage(settings.collections[0], sizeMap, keys);
        const t2 = computeCollectionStorage(settings.collections[1], sizeMap, keys);
        expect(t1.exclusiveKeys).not.toContain(4);
        expect(t1.exclusiveKeys).not.toContain(5);
        expect(t2.exclusiveKeys).not.toContain(4);
        expect(t2.exclusiveKeys).not.toContain(5);
    });

    it('コレクションが1つだけなら一致画像はすべて専有になる', () => {
        const settings = makeSettings();
        settings.collections = [settings.collections[0]];
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const stat = computeCollectionStorage(settings.collections[0], sizeMap, keys);
        expect(stat.exclusiveKeys).toEqual([1, 3]);
        expect(stat.exclusiveBytes).toBe(5000);
    });

    it('サイズ情報が欠けている画像は 0 バイトとして扱う', () => {
        const settings = makeSettings();
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const stat = computeCollectionStorage(settings.collections[0], new Map(), keys);
        expect(stat.imageCount).toBe(2);
        expect(stat.totalBytes).toBe(0);
    });

    it('一致する画像がなければ空の結果を返す', () => {
        const settings = makeSettings();
        settings.localImageMeta = { 1: { tags: ['無関係'] } };
        const { computeCollectionStorage } = makeCollectionLogic(settings);
        const stat = computeCollectionStorage(settings.collections[0], sizeMap, [1]);
        expect(stat).toEqual({ imageCount: 0, totalBytes: 0, exclusiveKeys: [], exclusiveBytes: 0 });
    });
});

describe('formatBytes', () => {
    it('0 バイトは "0 MB" を返す', () => {
        const { formatBytes } = makeCollectionLogic({});
        expect(formatBytes(0)).toBe('0 MB');
    });

    it('0.1MB 未満は KB 表記になる', () => {
        const { formatBytes } = makeCollectionLogic({});
        expect(formatBytes(50 * 1024)).toBe('50 KB');
    });

    it('0.1MB 以上は MB 表記（小数第1位）になる', () => {
        const { formatBytes } = makeCollectionLogic({});
        expect(formatBytes(12.34 * 1024 * 1024)).toBe('12.3 MB');
    });
});

// ---------- デタッチ後の再取り込み（既存コレクションへの統合） ----------

describe('importCollectionPackage — 既存コレクションへの統合', () => {
    it('mergeIntoCollectionId 指定時は新規コレクションを作らず既存に統合する', async () => {
        const settings = {
            oshiList: [{ id: 'os_a', name: 'アリス', color: '#ff0000', tags: [], group: '', memorial_dates: [] }],
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
            tags: [], event_types: [{ id: 'bday', label: '誕生日', icon: 'cake' }],
            localImageOrder: [], localImageMeta: {},
        };
        const { importCollectionPackage } = makeCollectionIo(settings);
        const result = await importCollectionPackage({
            version: 1, type: 'collection_package',
            collection: { name: 'チームA', color: '#f472b6' },
            oshiList: [
                { name: 'アリス', color: '#ff0000', tags: [], memorial_dates: [] },
                { name: 'ダン', color: '#0000ff', tags: [], memorial_dates: [] },
            ],
            event_types: [],
        }, 'co1');

        expect(settings.collections).toHaveLength(1);
        expect(result.collectionName).toBe('チームA');
        // 既存の os_a を保ちつつ、新規の推しが追加されている
        expect(settings.collections[0].oshiIds).toContain('os_a');
        expect(settings.collections[0].oshiIds).toHaveLength(2);
    });

    it('統合時に所属推しが重複しない', async () => {
        const settings = {
            oshiList: [{ id: 'os_a', name: 'アリス', color: '#ff0000', tags: [], group: '', memorial_dates: [] }],
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
            tags: [], event_types: [], localImageOrder: [], localImageMeta: {},
        };
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage({
            version: 1, type: 'collection_package',
            collection: { name: 'チームA', color: '#f472b6' },
            oshiList: [{ name: 'アリス', color: '#ff0000', tags: [], memorial_dates: [] }],
            event_types: [],
        }, 'co1');

        expect(settings.collections[0].oshiIds).toEqual(['os_a']);
    });

    it('存在しない mergeIntoCollectionId を渡した場合は新規コレクションを作成する', async () => {
        const settings = {
            oshiList: [], collections: [], tags: [], event_types: [],
            localImageOrder: [], localImageMeta: {},
        };
        const { importCollectionPackage } = makeCollectionIo(settings);
        await importCollectionPackage({
            version: 1, type: 'collection_package',
            collection: { name: '新コレクション', color: '#f472b6' },
            oshiList: [], event_types: [],
        }, 'co_missing');

        expect(settings.collections).toHaveLength(1);
        expect(settings.collections[0].name).toBe('新コレクション');
    });
});

// ---------- assignOshisToCollection（推しインポート時のコレクション指定） ----------

describe('assignOshisToCollection', () => {
    const baseSettings = () => ({
        oshiList: [
            { id: 'os_a', name: 'アリス' },
            { id: 'os_b', name: 'ボブ' },
            { id: 'os_c', name: 'キャロル' },
        ],
        collections: [
            { id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] },
        ],
    });

    it('指定なし（null / type: none）では何もせず null を返す', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        expect(assignOshisToCollection(null, ['os_b'])).toBeNull();
        expect(assignOshisToCollection({ type: 'none' }, ['os_b'])).toBeNull();
        expect(settings.collections[0].oshiIds).toEqual(['os_a']);
        expect(settings.collections).toHaveLength(1);
    });

    it('既存コレクションへ、新規追加分と同名再利用分を所属させる', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        // os_b = インポートで新規追加された推し、os_c = 同名で既存が再利用された推し、を想定
        const result = assignOshisToCollection({ type: 'existing', id: 'co1' }, ['os_b', 'os_c']);
        expect(result.collection.id).toBe('co1');
        expect(result.addedCount).toBe(2);
        expect(settings.collections[0].oshiIds).toEqual(['os_a', 'os_b', 'os_c']);
    });

    it('既に所属している推しは重複追加しない', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        const result = assignOshisToCollection({ type: 'existing', id: 'co1' }, ['os_a', 'os_b', 'os_b']);
        expect(result.addedCount).toBe(1);
        expect(settings.collections[0].oshiIds).toEqual(['os_a', 'os_b']);
    });

    it('存在しない既存コレクション ID では null を返し、何も変えない', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        expect(assignOshisToCollection({ type: 'existing', id: 'co_missing' }, ['os_b'])).toBeNull();
        expect(settings.collections[0].oshiIds).toEqual(['os_a']);
    });

    it('新規作成では既定色でコレクションを作り、推しを所属させる', () => {
        const settings = baseSettings();
        const { assignOshisToCollection, COLLECTION_DEFAULT_COLOR } = makeCollectionLogic(settings);
        const result = assignOshisToCollection({ type: 'new', name: ' 新チーム ' }, ['os_a', 'os_b']);
        expect(settings.collections).toHaveLength(2);
        expect(result.collection.name).toBe('新チーム'); // 前後空白は除去される
        expect(result.collection.color).toBe(COLLECTION_DEFAULT_COLOR);
        expect(result.collection.id).toMatch(/^co_/);
        expect(result.collection.oshiIds).toEqual(['os_a', 'os_b']);
        expect(result.addedCount).toBe(2);
    });

    it('新規作成で同名のコレクションが既にある場合は、既存へ所属させる（新規は作らない）', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        const result = assignOshisToCollection({ type: 'new', name: 'チームA' }, ['os_b']);
        expect(settings.collections).toHaveLength(1);
        expect(result.collection.id).toBe('co1');
        expect(settings.collections[0].oshiIds).toEqual(['os_a', 'os_b']);
    });

    it('新規作成で名前が空の場合は null を返し、コレクションを作らない', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        expect(assignOshisToCollection({ type: 'new', name: '   ' }, ['os_b'])).toBeNull();
        expect(settings.collections).toHaveLength(1);
    });

    it('所属させる推しが空の場合は null を返し、新規コレクションも作らない', () => {
        const settings = baseSettings();
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        expect(assignOshisToCollection({ type: 'new', name: '新チーム' }, [])).toBeNull();
        expect(settings.collections).toHaveLength(1);
    });

    it('collections が未初期化でも新規作成できる', () => {
        const settings = { oshiList: [{ id: 'os_a', name: 'アリス' }] };
        const { assignOshisToCollection } = makeCollectionLogic(settings);
        const result = assignOshisToCollection({ type: 'new', name: '初チーム' }, ['os_a']);
        expect(settings.collections).toHaveLength(1);
        expect(result.collection.oshiIds).toEqual(['os_a']);
    });
});
