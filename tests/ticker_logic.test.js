/**
 * ティッカーバーの非表示イベント件数集計（countTickerHiddenEvents）のユニットテスト
 */
import { describe, it, expect } from 'vitest';
import { extractCode, setupTestEnvironment } from './test-utils.js';

setupTestEnvironment();

const parseDateCode = extractCode('function parseDateString(', '\nfunction ');
const tagLogicCode = extractCode('// --- Tag Logic ---', '// --- Tag UI ---');
const collectionCode = extractCode('// --- Collection Logic ---', '// --- Memorial Tag Logic ---');
const tickerCode = extractCode('// --- Ticker Bar ---', '// --- Collection Bar ---');

/**
 * ティッカー集計ロジックをテスト用に生成する。
 * @param {Object} mockAppSettings - appSettings のモック
 * @returns {Object} ティッカー関連関数
 */
function makeTickerLogic(mockAppSettings) {
    const code = `
        ${parseDateCode}
        ${tagLogicCode}
        ${collectionCode}
        ${tickerCode}
        return { countTickerHiddenEvents };
    `;
    return new Function('appSettings', code)(mockAppSettings);
}

const COLLECTION = { id: 'co1', name: 'C1', color: '#000000', oshiIds: ['os_a', 'os_b', 'os_c'] };

function makeSettings() {
    return {
        oshiList: [
            // コレクション内・グループ G1
            { id: 'os_a', name: 'A', group: 'G1', memorial_dates: [{ date: '2026/05/10', is_annual: false }] },
            // コレクション内・グループ G2（5月と6月にイベント）
            { id: 'os_b', name: 'B', group: 'G2', memorial_dates: [
                { date: '2026/05/20', is_annual: false },
                { date: '2026/06/01', is_annual: false },
            ] },
            // コレクション内・グループ名に前後空白（trim で G1 扱い）
            { id: 'os_c', name: 'C', group: ' G1 ', memorial_dates: [{ date: '5/15', is_annual: true }] },
            // コレクション外（当年一致1件・年次1件・年不一致1件）
            { id: 'os_d', name: 'D', group: 'G1', memorial_dates: [
                { date: '2026/05/05', is_annual: false },
                { date: '2025/05/05', is_annual: true },
                { date: '2025/05/06', is_annual: false },
            ] },
            // 名前なしは集計対象外
            { id: 'os_e', name: '', group: 'G1', memorial_dates: [{ date: '2026/05/01', is_annual: false }] },
            // ID なしはコレクション所属と判定されないため非表示側に数える
            { name: 'F', group: 'G1', memorial_dates: [{ date: '2026/05/01', is_annual: false }] },
        ],
    };
}

describe('countTickerHiddenEvents', () => {
    it('コレクション未選択の場合は 0 を返す', () => {
        const { countTickerHiddenEvents } = makeTickerLogic(makeSettings());
        expect(countTickerHiddenEvents(null, null, 2026, 5)).toBe(0);
    });

    it('コレクションのみ選択中はコレクション外の当月イベントだけを数える', () => {
        const { countTickerHiddenEvents } = makeTickerLogic(makeSettings());
        // D: 当年一致1件 + 年次1件（年不一致の非年次は除く）、F: 1件
        expect(countTickerHiddenEvents(COLLECTION, null, 2026, 5)).toBe(3);
    });

    it('グループ選択中はコレクション内の別グループの推しも数える', () => {
        const { countTickerHiddenEvents } = makeTickerLogic(makeSettings());
        // コレクション外3件 + B（G2）の5月分1件。A と C（trim で G1）は表示対象
        expect(countTickerHiddenEvents(COLLECTION, 'G1', 2026, 5)).toBe(4);
    });

    it('選択グループを切り替えると表示対象になる推しが入れ替わる', () => {
        const { countTickerHiddenEvents } = makeTickerLogic(makeSettings());
        // コレクション外3件 + A（G1）1件 + C（G1・年次）1件。B（G2）は表示対象
        expect(countTickerHiddenEvents(COLLECTION, 'G2', 2026, 5)).toBe(5);
    });

    it('対象月以外のイベントは数えない', () => {
        const { countTickerHiddenEvents } = makeTickerLogic(makeSettings());
        // 6月: コレクション外の推しに6月のイベントはない（B の6月分はコレクション内）
        expect(countTickerHiddenEvents(COLLECTION, null, 2026, 6)).toBe(0);
        // グループ選択中は B の6月分が非表示側に入る
        expect(countTickerHiddenEvents(COLLECTION, 'G1', 2026, 6)).toBe(1);
    });
});
