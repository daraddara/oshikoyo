import { describe, it, expect } from 'vitest';
import { extractCode, loadModule } from './test-utils.js';

const codeBlocks = [
    // validateImportedSettings は ensureOshiIds / normalizeThemes に依存する
    extractCode('// --- Theme Logic ---', '// --- Memorial Tag Logic ---'),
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
        const { oshiList, themes, activeThemeId, activeThemeGroup, themesMigratedFromGroups, ...rest } = result;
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
        expect(themes).toEqual([]);
        expect(activeThemeId).toBeNull();
        expect(activeThemeGroup).toBeNull();
        expect(themesMigratedFromGroups).toBe(false);
    });

    it('themes の存在しない推しID参照を除去する', () => {
        const input = {
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [] }],
            themes: [
                { id: 'th1', name: 'テーマ1', color: '#f472b6', oshiIds: ['os1', 'os_missing'] },
                { id: 'th2', name: '', color: '#f472b6', oshiIds: [] },  // 名前なしは除去
            ],
            activeThemeId: 'th1',
        };
        const result = validateImportedSettings(input);
        expect(result.themes).toHaveLength(1);
        expect(result.themes[0].oshiIds).toEqual(['os1']);
        expect(result.activeThemeId).toBe('th1');
    });

    it('存在しないテーマを指す activeThemeId は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [],
            themes: [],
            activeThemeId: 'th_missing',
        });
        expect(result.activeThemeId).toBeNull();
    });

    it('選択中テーマ内に実在する activeThemeGroup は保持する', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            themes: [{ id: 'th1', name: 'テーマ1', color: '#f472b6', oshiIds: ['os1'] }],
            activeThemeId: 'th1',
            activeThemeGroup: '組織A',
        });
        expect(result.activeThemeGroup).toBe('組織A');
    });

    it('テーマ内に存在しない activeThemeGroup は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            themes: [{ id: 'th1', name: 'テーマ1', color: '#f472b6', oshiIds: ['os1'] }],
            activeThemeId: 'th1',
            activeThemeGroup: '組織Z',
        });
        expect(result.activeThemeGroup).toBeNull();
    });

    it('テーマ未選択なら activeThemeGroup は null に落とす', () => {
        const result = validateImportedSettings({
            oshiList: [{ id: 'os1', name: 'A', color: '#ff0000', memorial_dates: [], tags: [], group: '組織A' }],
            themes: [{ id: 'th1', name: 'テーマ1', color: '#f472b6', oshiIds: ['os1'] }],
            activeThemeId: null,
            activeThemeGroup: '組織A',
        });
        expect(result.activeThemeGroup).toBeNull();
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
