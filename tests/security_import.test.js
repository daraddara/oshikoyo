import { describe, it, expect } from 'vitest';
import { extractCode, loadModule } from './test-utils.js';

const codeBlocks = [
    // validateImportedSettings は ensureOshiIds / normalizeCollections に依存する
    extractCode('// --- Collection Logic ---', '// --- Memorial Tag Logic ---'),
    extractCode('// Helper: Validate Imported Settings', '// --- Validation Logic End ---')
];

const { validateImportedSettings } = loadModule(codeBlocks, ['validateImportedSettings']);

describe('Security: Import Settings Validation', () => {
    it('should strip unknown properties', () => {
        const input = {
            startOfWeek: 1,
            maliciousProperty: '<script>alert("xss")</script>',
            oshiList: []
        };
        const result = validateImportedSettings(input);
        expect(result.maliciousProperty).toBeUndefined();
        expect(result.startOfWeek).toBe(1);
    });

    it('should reject missing or invalid oshiList', () => {
        const inputNoList = { startOfWeek: 1 };
        const inputInvalidList = { oshiList: "not an array" };

        expect(validateImportedSettings(inputNoList)).toBeNull();
        expect(validateImportedSettings(inputInvalidList)).toBeNull();
    });

    it('should sanitize oshiList item properties and set defaults', () => {
        const input = {
            oshiList: [
                {
                    name: 'Valid Name',
                    memorial_dates: [{ type_id: 'bday', date: '5/1', is_annual: true }],
                    color: '#ff0000',
                    unknownProp: 'drop me'
                }
            ]
        };
        const result = validateImportedSettings(input);
        expect(result.oshiList[0].name).toBe('Valid Name');
        expect(result.oshiList[0].memorial_dates).toHaveLength(1);
        expect(result.oshiList[0].memorial_dates[0].type_id).toBe('bday');
        expect(result.oshiList[0].unknownProp).toBeUndefined();
    });

    it('should drop null or non-object items from oshiList', () => {
        const input = {
            oshiList: [
                { name: 'Oshi 1' },
                null,
                "invalid string item",
                { name: 'Oshi 2' }
            ]
        };
        const result = validateImportedSettings(input);
        expect(result.oshiList.length).toBe(2);
        expect(result.oshiList[0].name).toBe('Oshi 1');
        expect(result.oshiList[1].name).toBe('Oshi 2');
    });

    it('should prevent prototype pollution', () => {
        const payload = JSON.parse('{"__proto__":{"polluted":"yes"},"oshiList":[]}');
        const result = validateImportedSettings(payload);

        // Ensure __proto__ is not copied
        expect(result.__proto__).toBe(Object.prototype);
        expect({}.polluted).toBeUndefined();

        // Also verify the object itself doesn't contain the key
        expect(result.polluted).toBeUndefined();
    });

    it('should parse valid full settings correctly', () => {
        const input = {
            startOfWeek: 1,
            monthCount: 2,
            layoutDirection: 'column',
            mediaMode: 'random',
            mediaPosition: 'right',
            mediaSize: 300,
            mediaIntervalPreset: '10m',
            layoutMode: 'top',
            oshiList: [
                {
                    name: 'Test Oshi',
                    memorial_dates: [
                        { type_id: 'bday',  date: '2000/01/01', is_annual: true },
                        { type_id: 'debut', date: '2020/01/01', is_annual: true }
                    ],
                    color: '#ff0000',
                    tags: ['ライブ', '衣装A'],
                }
            ]
        };
        const result = validateImportedSettings(input);
        // id は復元時に自動採番されるため、生成値を除いて比較する
        const { id, ...oshiWithoutId } = result.oshiList[0];
        expect(id).toMatch(/^os_/);
        expect(oshiWithoutId).toEqual({
            ...input.oshiList[0],
            group: '',
            avatar: null,
        });
        const { oshiList, collections, activeCollectionId, activeCollectionGroup, ...rest } = result;
        expect(rest).toEqual({
            startOfWeek: input.startOfWeek,
            monthCount: input.monthCount,
            layoutDirection: input.layoutDirection,
            mediaMode: input.mediaMode,
            mediaPosition: input.mediaPosition,
            mediaSize: input.mediaSize,
            mediaIntervalPreset: input.mediaIntervalPreset,
            layoutMode: input.layoutMode,
        });
        expect(collections).toEqual([]);
        expect(activeCollectionId).toBeNull();
        expect(activeCollectionGroup).toBeNull();
    });

    it('collections の存在しない推しID参照を除去する', () => {
        const input = {
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [] }],
            collections: [
                { id: 'co1', name: 'コレクション1', color: '#f472b6', oshiIds: ['os1', 'os_missing'] },
                { id: 'co2', name: '', color: '#f472b6', oshiIds: [] },  // 名前なしは除去
            ],
            activeCollectionId: 'co1',
        };
        const result = validateImportedSettings(input);
        expect(result.collections).toHaveLength(1);
        expect(result.collections[0].oshiIds).toEqual(['os1']);
        expect(result.activeCollectionId).toBe('co1');
    });

    it('存在しないコレクションを指す activeCollectionId は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [],
            collections: [],
            activeCollectionId: 'co_missing',
        });
        expect(result.activeCollectionId).toBeNull();
    });

    it('選択中コレクション内に実在する activeCollectionGroup は保持する', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'コレクション1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
            activeCollectionGroup: '組織A',
        });
        expect(result.activeCollectionGroup).toBe('組織A');
    });

    it('コレクション内に存在しない activeCollectionGroup は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'コレクション1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: 'co1',
            activeCollectionGroup: '組織Z',
        });
        expect(result.activeCollectionGroup).toBeNull();
    });

    it('コレクション未選択なら activeCollectionGroup は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            collections: [{ id: 'co1', name: 'コレクション1', color: '#f472b6', oshiIds: ['os1'] }],
            activeCollectionId: null,
            activeCollectionGroup: '組織A',
        });
        expect(result.activeCollectionGroup).toBeNull();
    });

    it('should strip deprecated fanArtTag and emit tags array', () => {
        const input = {
            oshiList: [
                {
                    name: 'Test Oshi',
                    color: '#ff0000',
                    fanArtTag: '#testart',
                }
            ]
        };
        const result = validateImportedSettings(input);
        expect(result.oshiList[0].fanArtTag).toBeUndefined();
        expect(result.oshiList[0].tags).toEqual([]);
    });
});
