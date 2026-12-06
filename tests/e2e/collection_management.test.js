/**
 * コレクション管理 E2Eテスト（デスクトップ）
 *
 * テスト対象:
 * 1. コレクションの新規追加フロー（追加→一覧反映→コレクションバー表示）
 * 2. コレクション切替によるカレンダー記念日表示の絞り込み
 * 3. 推し編集モーダルからの所属コレクション変更
 * 4. コレクションの削除（推し本体は残ること）
 * 5. 旧「所属グループ」からのコレクション自動移行
 *
 * モバイルでは管理UIが異なるため、デスクトップのみで実行。
 */
import { test, expect } from '@playwright/test';

/** 推しのテスト用データ（記念日は 2024-01 に集中させて1ヶ月表示で検証する） */
const OSHI_A = {
    id: 'os_a', name: 'アリス', color: '#ff0000', tags: [], group: '',
    memorial_dates: [{ type_id: 'bday', date: '1/10', is_annual: true }],
};
const OSHI_B = {
    id: 'os_b', name: 'ボブ', color: '#00ff00', tags: [], group: '',
    memorial_dates: [{ type_id: 'bday', date: '1/20', is_annual: true }],
};

const BASE_SETTINGS = {
    startOfWeek: 0,
    monthCount: 1,
    layoutDirection: 'row',
    layoutMode: 'smart',
    immersiveMode: false,
    oshiList: [OSHI_A, OSHI_B],
    mediaMode: 'single',
    mediaPosition: 'top',
    imageCompressMode: 'standard',
    collections: [],
    activeCollectionId: null,
};

/** 指定した設定でアプリを開く（リロード後に上書きしないよう空の場合のみ投入する） */
async function openApp(page, settings) {
    await page.clock.install({ time: new Date('2024-01-01T00:00:00Z') });
    await page.addInitScript((s) => {
        if (!window.localStorage.getItem('oshikoyo_settings')) {
            window.localStorage.setItem('oshikoyo_settings', JSON.stringify(s));
        }
        // デフォルト画像の自動投入を抑止し、IndexedDB のキー採番をテスト側で確定させる
        window.localStorage.setItem('oshikoyo_seeded', '1');
    }, settings);
    await page.goto('/index.html');
    await page.waitForLoadState('networkidle');
}

/** 設定モーダル→推し管理モーダル→コレクション管理モーダルを開く */
async function openCollectionManager(page) {
    await page.locator('#btnSettings').click();
    await expect(page.locator('#settingsModal')).toBeVisible();
    await page.locator('#btnOpenOshiManager').click();
    await expect(page.locator('#oshiManagementModal')).toBeVisible();
    await page.locator('#btnOpenCollectionManager').click();
    await expect(page.locator('#collectionManagerModal')).toBeVisible();
}

/** IndexedDB に既知サイズのダミー画像を投入する（キーは 1,2,3... の自動採番） */
async function seedImages(page, count) {
    await page.evaluate(async (n) => {
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('OshikoyoDB', 1);
            req.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains('images')) d.createObjectStore('images', { autoIncrement: true });
            };
            req.onsuccess = (e) => resolve(e.target.result);
            req.onerror = (e) => reject(e.target.error);
        });
        await new Promise((resolve, reject) => {
            const tx = db.transaction('images', 'readwrite');
            const store = tx.objectStore('images');
            for (let i = 0; i < n; i++) {
                const bytes = new Uint8Array(1024 * (i + 1));
                store.add(new File([bytes], `img${i + 1}.png`, { type: 'image/png' }));
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
    }, count);
}

test.describe('コレクション管理', () => {
    test.beforeEach(async ({ isMobile }, testInfo) => {
        if (isMobile) testInfo.skip();
    });

    // ----------------------------------------------------------
    // コレクション作成
    // ----------------------------------------------------------
    test('コレクション作成: 未登録時は空状態が表示されること', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);
        await openCollectionManager(page);

        await expect(page.locator('#collectionManagerEmpty')).toBeVisible();
        await expect(page.locator('#collectionManagerEmpty')).toContainText('まだコレクションがありません');
    });

    test('コレクション作成: 名前と所属推しを指定して保存すると一覧に反映されること', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);
        await openCollectionManager(page);

        await page.locator('#btnCollectionCreate').click();
        await expect(page.locator('#collectionEditModal')).toBeVisible();
        await expect(page.locator('#collectionEditTitle')).toHaveText('コレクションを新規追加');

        await page.locator('#collectionEditName').fill('推しグループ1');
        // アリスのみを所属させる
        await page.locator('#collectionEditOshiList input[type="checkbox"]').first().check();
        await page.locator('#btnCollectionEditSave').click();

        await expect(page.locator('#collectionEditModal')).not.toBeVisible();
        await expect(page.locator('#collectionManagerList')).toContainText('推しグループ1');
        await expect(page.locator('#collectionManagerList')).toContainText('1人');
    });

    test('コレクション作成: 設定画面を閉じなくても登録数が即時更新されること', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);
        await openCollectionManager(page);

        await expect(page.locator('#collectionCount')).toHaveText('0');
        await page.locator('#btnCollectionCreate').click();
        await page.locator('#collectionEditName').fill('件数更新コレクション');
        await page.locator('#btnCollectionEditSave').click();

        // コレクション管理・設定モーダルを閉じずに、背面の設定画面の件数を確認する。
        await expect(page.locator('#collectionCount')).toHaveText('1');
    });

    test('コレクション作成: 名前が空のまま保存するとエラートーストが出て閉じないこと', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);
        await openCollectionManager(page);

        await page.locator('#btnCollectionCreate').click();
        await page.locator('#btnCollectionEditSave').click();

        await expect(page.locator('#collectionEditModal')).toBeVisible();
        await expect(page.locator('.toast-message')).toBeVisible({ timeout: 3000 });
    });

    test('コレクション作成: 同名コレクションは作成できないこと', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: '既存コレクション', color: '#f472b6', oshiIds: ['os_a'] }],
        });
        await openCollectionManager(page);

        await page.locator('#btnCollectionCreate').click();
        await page.locator('#collectionEditName').fill('既存コレクション');
        await page.locator('#btnCollectionEditSave').click();

        await expect(page.locator('#collectionEditModal')).toBeVisible();
        await expect(page.locator('.toast-message')).toContainText('同じ名前のコレクション');
    });

    // ----------------------------------------------------------
    // コレクションバーによる絞り込み
    // ----------------------------------------------------------
    test('コレクションバー: コレクション登録時にチップが表示されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
        });

        const bar = page.locator('#focusFilterBar');
        await expect(bar).toBeVisible();
        await expect(bar).toContainText('すべて');
        await expect(bar).toContainText('チームA');
    });

    test('コレクションバー: コレクション未登録ならバーは非表示のままであること', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);
        await expect(page.locator('#focusFilterBar')).not.toBeVisible();
    });

    test('コレクション切替: 選択したコレクションの推しのみカレンダーに表示されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
        });

        // 初期状態（すべて）では両方表示
        const wrapper = page.locator('#calendarWrapper');
        await expect(wrapper).toContainText('アリス');
        await expect(wrapper).toContainText('ボブ');

        // コレクションを選択するとコレクション外の推しが消える
        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await expect(wrapper).toContainText('アリス');
        await expect(wrapper).not.toContainText('ボブ');

        // 「すべて」に戻すと再び両方表示される
        await page.locator('#focusFilterBar button', { hasText: 'すべて' }).click();
        await expect(wrapper).toContainText('ボブ');
    });

    test('コレクション切替: 選択状態がリロード後も保持されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
        });

        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await expect(page.locator('#calendarWrapper')).not.toContainText('ボブ');

        await page.reload();
        await page.waitForLoadState('networkidle');

        await expect(page.locator('#focusFilterBar button.active')).toHaveText('チームA');
        await expect(page.locator('#calendarWrapper')).not.toContainText('ボブ');
    });

    // ----------------------------------------------------------
    // 推し編集モーダルからの所属変更
    // ----------------------------------------------------------
    test('推し編集: 所属コレクションのチェックを変更すると絞り込みに反映されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
            activeCollectionId: 'co1',
        });

        // コレクション選択中なのでボブは非表示
        await expect(page.locator('#calendarWrapper')).not.toContainText('ボブ');

        // ボブの編集画面を開いてチームAにチェックを入れる
        await page.locator('#btnSettings').click();
        await page.locator('#btnOpenOshiManager').click();
        await page.locator('#oshiTableBody tr', { hasText: 'ボブ' })
            .locator('button[aria-label="推しの編集"]').click();
        await expect(page.locator('#oshiEditModal')).toBeVisible();

        const collectionCheck = page.locator('#oshiEditCollections input[type="checkbox"]');
        await expect(collectionCheck).toHaveCount(1);
        await expect(collectionCheck).not.toBeChecked();
        await collectionCheck.check();
        await page.locator('#btnOshiEditSave').click();

        await page.locator('#btnCloseOshiManager').click();
        await page.locator('#btnClose').click();

        await expect(page.locator('#calendarWrapper')).toContainText('ボブ');
    });

    test('推し編集: コレクション未登録時は案内文が表示されること', async ({ page }) => {
        await openApp(page, BASE_SETTINGS);

        await page.locator('#btnSettings').click();
        await page.locator('#btnOpenOshiManager').click();
        await page.locator('#btnOshiAddTop').click();
        await expect(page.locator('#oshiEditModal')).toBeVisible();

        await expect(page.locator('#oshiEditCollectionsEmpty')).toBeVisible();
        await expect(page.locator('#oshiEditCollections input[type="checkbox"]')).toHaveCount(0);
    });

    // ----------------------------------------------------------
    // コレクション削除
    // ----------------------------------------------------------
    test('コレクション削除: コレクションのみ削除され推しは残ること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: '削除対象', color: '#f472b6', oshiIds: ['os_a'] }],
        });
        await openCollectionManager(page);

        await page.locator('#collectionManagerList .collection-row', { hasText: '削除対象' })
            .locator('button[aria-label*="削除"]').click();
        await page.locator('.confirm-dialog button', { hasText: '削除する' }).click();

        await expect(page.locator('#collectionManagerList')).not.toContainText('削除対象');
        await expect(page.locator('#collectionManagerEmpty')).toBeVisible();

        // 推し本体は残っている
        await page.locator('#btnCloseCollectionManager').click();
        await expect(page.locator('#oshiTableBody')).toContainText('アリス');
    });

    // ----------------------------------------------------------
    // 容量表示・エクスポート（専有画像の削除）
    // ----------------------------------------------------------
    test('容量表示: コレクションごとの画像枚数と専有容量が表示されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [
                { id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] },
                { id: 'co2', name: 'チームB', color: '#60a5fa', oshiIds: ['os_b'] },
            ],
            localImageOrder: [1, 2, 3],
            localImageMeta: {
                1: { tags: ['アリス'] },            // チームA 専有
                2: { tags: ['ボブ'] },              // チームB 専有
                3: { tags: ['アリス', 'ボブ'] },    // 両コレクションで共有
            },
        });
        await seedImages(page, 3);
        await page.reload();
        await page.waitForLoadState('networkidle');
        await openCollectionManager(page);

        const rowA = page.locator('#collectionManagerList .collection-row', { hasText: 'チームA' });
        // 一致は画像1と画像3の2枚、うち専有は画像1のみ
        await expect(rowA.locator('.collection-row__storage')).toContainText('画像2枚');
        await expect(rowA.locator('.collection-row__storage')).toContainText('専有');
    });

    test('エクスポート: 専有画像がないコレクションは削除チェックボックスが無効化されること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [
                { id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] },
                { id: 'co2', name: 'チームB', color: '#60a5fa', oshiIds: ['os_b'] },
            ],
            localImageOrder: [1],
            localImageMeta: { 1: { tags: ['アリス', 'ボブ'] } },  // 両コレクションで共有のみ
        });
        await seedImages(page, 1);
        await page.reload();
        await page.waitForLoadState('networkidle');
        await openCollectionManager(page);

        const rowA = page.locator('#collectionManagerList .collection-row', { hasText: 'チームA' });
        await expect(rowA.locator('.collection-row__storage')).toContainText('すべて共有');
        // 「降ろす」ボタンは廃止され、行のボタンはエクスポートに統合されていること
        await expect(rowA.locator('.collection-row__detach')).toHaveCount(0);

        await rowA.locator('button', { hasText: 'エクスポート' }).click();
        await expect(page.locator('#collectionExportRun')).toBeVisible();
        // 画像込みを選んでも、専有画像がなければ削除チェックは無効のまま
        await page.locator('#collectionExportGz').click();
        await expect(page.locator('#collectionExportDeleteExclusive')).toBeDisabled();
        await expect(page.locator('#collectionExportDeleteNote')).toContainText('削除できる専有画像はありません');
        await page.locator('#collectionExportCancel').click();
    });

    test('エクスポート: 画像込み＋削除チェックで専有画像のみ削除され共有画像は残ること', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [
                { id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] },
                { id: 'co2', name: 'チームB', color: '#60a5fa', oshiIds: ['os_b'] },
            ],
            localImageOrder: [1, 2, 3],
            localImageMeta: {
                1: { tags: ['アリス'] },            // チームA 専有 → 削除対象
                2: { tags: ['ボブ'] },              // チームB 専有 → 残る
                3: { tags: ['アリス', 'ボブ'] },    // 共有 → 残る
            },
        });
        await seedImages(page, 3);
        await page.reload();
        await page.waitForLoadState('networkidle');
        await openCollectionManager(page);

        const rowA = page.locator('#collectionManagerList .collection-row', { hasText: 'チームA' });
        await rowA.locator('button', { hasText: 'エクスポート' }).click();
        await expect(page.locator('#collectionExportRun')).toBeVisible();

        // 画像込み形式を選び、専有画像の削除にチェックを入れる
        await page.locator('#collectionExportGz').click();
        await expect(page.locator('#collectionExportDeleteExclusive')).toBeEnabled();
        await page.locator('#collectionExportDeleteExclusive').check();

        const downloadPromise = page.waitForEvent('download');
        await page.locator('#collectionExportRun').click();

        // 画像込みパッケージがエクスポートされること
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toMatch(/^oshikoyo_collection_.*\.json\.gz$/);

        // 専有画像（キー1）のみが削除されること
        await expect.poll(async () => await page.evaluate(async () => {
            const db = await new Promise((resolve) => {
                const req = indexedDB.open('OshikoyoDB', 1);
                req.onsuccess = (e) => resolve(e.target.result);
            });
            const keys = await new Promise((resolve) => {
                const req = db.transaction('images', 'readonly').objectStore('images').getAllKeys();
                req.onsuccess = () => resolve(req.result);
            });
            db.close();
            return keys;
        })).toEqual([2, 3]);

        // 設定側のメタデータからも除去されること
        const meta = await page.evaluate(() =>
            JSON.parse(window.localStorage.getItem('oshikoyo_settings')).localImageMeta);
        expect(meta['1']).toBeUndefined();
        expect(meta['3']).toBeDefined();

        // コレクションと推しは残ること
        await expect(page.locator('#collectionManagerList')).toContainText('チームA');
    });

    test('エクスポート: 削除チェックなしでは画像が削除されないこと', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
            localImageOrder: [1],
            localImageMeta: { 1: { tags: ['アリス'] } },
        });
        await seedImages(page, 1);
        await page.reload();
        await page.waitForLoadState('networkidle');
        await openCollectionManager(page);

        const rowA = page.locator('#collectionManagerList .collection-row', { hasText: 'チームA' });
        await rowA.locator('button', { hasText: 'エクスポート' }).click();
        await expect(page.locator('#collectionExportRun')).toBeVisible();
        await page.locator('#collectionExportGz').click();
        await expect(page.locator('#collectionExportDeleteExclusive')).toBeEnabled();
        await expect(page.locator('#collectionExportDeleteExclusive')).not.toBeChecked();

        const downloadPromise = page.waitForEvent('download');
        await page.locator('#collectionExportRun').click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toMatch(/^oshikoyo_collection_.*\.json\.gz$/);

        const keys = await page.evaluate(async () => {
            const db = await new Promise((resolve) => {
                const req = indexedDB.open('OshikoyoDB', 1);
                req.onsuccess = (e) => resolve(e.target.result);
            });
            const result = await new Promise((resolve) => {
                const req = db.transaction('images', 'readonly').objectStore('images').getAllKeys();
                req.onsuccess = () => resolve(req.result);
            });
            db.close();
            return result;
        });
        expect(keys).toEqual([1]);
    });

    test('エクスポート: ダイアログでキャンセルすると画像が削除されないこと', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a'] }],
            localImageOrder: [1],
            localImageMeta: { 1: { tags: ['アリス'] } },
        });
        await seedImages(page, 1);
        await page.reload();
        await page.waitForLoadState('networkidle');
        await openCollectionManager(page);

        const rowA = page.locator('#collectionManagerList .collection-row', { hasText: 'チームA' });
        await rowA.locator('button', { hasText: 'エクスポート' }).click();
        await expect(page.locator('#collectionExportRun')).toBeVisible();
        await page.locator('#collectionExportGz').click();
        await page.locator('#collectionExportDeleteExclusive').check();
        await page.locator('#collectionExportCancel').click();
        await expect(page.locator('#collectionExportRun')).not.toBeVisible();

        const keys = await page.evaluate(async () => {
            const db = await new Promise((resolve) => {
                const req = indexedDB.open('OshikoyoDB', 1);
                req.onsuccess = (e) => resolve(e.target.result);
            });
            const result = await new Promise((resolve) => {
                const req = db.transaction('images', 'readonly').objectStore('images').getAllKeys();
                req.onsuccess = () => resolve(req.result);
            });
            db.close();
            return result;
        });
        expect(keys).toEqual([1]);
    });

    // ----------------------------------------------------------
    // グループ絞り込み
    // ----------------------------------------------------------
    const OSHI_C = {
        id: 'os_c', name: 'キャロル', color: '#0000ff', tags: [], group: 'グループA',
        memorial_dates: [{ type_id: 'bday', date: '1/15', is_annual: true }],
    };
    const GROUP_SETTINGS = {
        ...BASE_SETTINGS,
        oshiList: [
            { ...OSHI_A, group: 'グループA' },
            { ...OSHI_B, group: 'グループB' },
            OSHI_C,
        ],
        collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a', 'os_b', 'os_c'] }],
    };

    test('グループ絞り込み: コレクション選択時にグループバーが表示されカレンダーが絞られること', async ({ page }) => {
        await openApp(page, GROUP_SETTINGS);

        // コレクション未選択ではグループバーは非表示
        await expect(page.locator('#collectionGroupBar')).not.toBeVisible();

        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();

        // グループバーが表示され、コレクション内のグループが列挙される
        const groupBar = page.locator('#collectionGroupBar');
        await expect(groupBar).toBeVisible();
        await expect(groupBar).toContainText('すべて');
        await expect(groupBar).toContainText('グループA');
        await expect(groupBar).toContainText('グループB');

        const wrapper = page.locator('#calendarWrapper');
        await expect(wrapper).toContainText('アリス');
        await expect(wrapper).toContainText('ボブ');
        await expect(wrapper).toContainText('キャロル');

        // グループAを選ぶとグループBのボブだけが消える
        await groupBar.locator('button', { hasText: 'グループA' }).click();
        await expect(wrapper).toContainText('アリス');
        await expect(wrapper).toContainText('キャロル');
        await expect(wrapper).not.toContainText('ボブ');

        // グループバーの「すべて」で戻る
        await groupBar.locator('button', { hasText: 'すべて' }).click();
        await expect(wrapper).toContainText('ボブ');
    });

    test('グループ絞り込み: グループのないコレクションではグループバーが出ないこと', async ({ page }) => {
        await openApp(page, {
            ...BASE_SETTINGS,
            collections: [{ id: 'co1', name: 'チームA', color: '#f472b6', oshiIds: ['os_a', 'os_b'] }],
        });

        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await expect(page.locator('#calendarWrapper')).toContainText('アリス');
        await expect(page.locator('#collectionGroupBar')).not.toBeVisible();
    });

    test('グループ絞り込み: コレクションを切り替えるとグループ選択がリセットされること', async ({ page }) => {
        await openApp(page, GROUP_SETTINGS);

        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await page.locator('#collectionGroupBar button', { hasText: 'グループA' }).click();
        await expect(page.locator('#calendarWrapper')).not.toContainText('ボブ');

        // コレクションを「すべて」に戻すとグループバーが消え、選択も解除される
        await page.locator('#focusFilterBar button', { hasText: 'すべて' }).click();
        await expect(page.locator('#collectionGroupBar')).not.toBeVisible();
        const savedGroup = await page.evaluate(() =>
            JSON.parse(window.localStorage.getItem('oshikoyo_settings')).activeCollectionGroup);
        expect(savedGroup).toBeNull();

        // コレクションを選び直してもグループ絞り込みは適用されていない
        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await expect(page.locator('#calendarWrapper')).toContainText('ボブ');
        await expect(page.locator('#collectionGroupBar button.active')).toHaveText('すべて');
    });

    test('グループ絞り込み: 選択状態がリロード後も保持されること', async ({ page }) => {
        await openApp(page, GROUP_SETTINGS);

        await page.locator('#focusFilterBar button', { hasText: 'チームA' }).click();
        await page.locator('#collectionGroupBar button', { hasText: 'グループB' }).click();
        await expect(page.locator('#calendarWrapper')).not.toContainText('アリス');

        await page.reload();
        await page.waitForLoadState('networkidle');

        await expect(page.locator('#collectionGroupBar button.active')).toHaveText('グループB');
        await expect(page.locator('#calendarWrapper')).toContainText('ボブ');
        await expect(page.locator('#calendarWrapper')).not.toContainText('アリス');
        await expect(page.locator('#calendarWrapper')).not.toContainText('キャロル');
    });
});
