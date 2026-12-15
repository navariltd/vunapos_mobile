import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';

jest.mock('@/features/auth/AppSessionProvider', () => ({
  useAppSession: jest.fn(),
}));

jest.mock('@/services/NetworkStatusProvider', () => ({
  useNetworkStatus: () => ({ connectionStatus: 'online' }),
}));

jest.mock('@/services/frappeClient', () => ({
  FrappeClientError: class FrappeClientError extends Error {},
  getVunaMethod: jest.fn(),
}));

import { useAppSession } from '@/features/auth/AppSessionProvider';
import { usePosItemSearch } from '@/features/pos/hooks/usePosItemSearch';
import { getVunaMethod } from '@/services/frappeClient';
import { posCache } from '@/services/posCache';

const mockGetVunaMethod = jest.mocked(getVunaMethod);
const mockUseAppSession = jest.mocked(useAppSession);
const invalidateSession = jest.fn();

describe('usePosItemSearch', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await posCache.clearNamespace({
      companyUrl: 'https://vuna.example.com',
      posProfile: 'POS-001',
      userId: 'sid-1',
    });
    mockUseAppSession.mockReturnValue({
      companyUrl: 'https://vuna.example.com',
      invalidateSession,
      sessionId: 'sid-1',
    } as unknown as ReturnType<typeof useAppSession>);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('searches the authenticated catalogue with the active POS profile', async () => {
    mockGetVunaMethod.mockResolvedValue([{ actual_qty: 4, barcode: '012345', item_code: 'BAR-001', item_name: 'Barcode item', rate: 120 }]);
    const hook = await renderHook(() => usePosItemSearch({ posProfile: 'POS-001', query: '012345' }));

    await waitFor(() => expect(hook.result.current.items).toEqual([{ actual_qty: 4, barcode: '012345', item_code: 'BAR-001', item_name: 'Barcode item', rate: 120 }]));

    expect(mockGetVunaMethod).toHaveBeenCalledWith('https://vuna.example.com', 'sid-1', 'vunapos.api.item.search_items', {
      limit: 60,
      pos_profile: 'POS-001',
      query: '012345',
    }, expect.any(AbortSignal));
  });

  it('keeps a server-resolved serial without admitting cached or live rows outside the profile',async()=>{
    const permitted={item_code:"MILK",item_name:"Milk",item_group:"Dairy"};
    const excluded={item_code:"SN-002",item_name:"SN-002",item_group:"Other"};
    mockGetVunaMethod.mockResolvedValue([permitted,excluded]);
    const hook=await renderHook(()=>usePosItemSearch({initialItems:[excluded],itemGroups:["Dairy"],posProfile:"POS-001",query:"SN-002"}));
    await waitFor(()=>expect(hook.result.current.items).toEqual([permitted]));
  });

  it('reuses ranked rows across unrelated renders but immediately reapplies changed group permissions', async () => {
    const milk = {item_code: 'MLK', item_name: 'Milk', item_group: 'Dairy'};
    const initialItems = [milk];
    const groups = ['Dairy'];
    mockGetVunaMethod.mockResolvedValue([milk]);
    const hook = await renderHook(({itemGroups}: {itemGroups: string[]}) =>
      usePosItemSearch({initialItems, itemGroups, posProfile: 'POS-001', query: 'milk'}),
      {initialProps: {itemGroups: groups}});
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    const ranked = hook.result.current.items;
    expect(ranked).toEqual([milk]);
    await hook.rerender({itemGroups: groups});
    expect(hook.result.current.items).toBe(ranked);
    await hook.rerender({itemGroups: []});
    expect(hook.result.current.items).toEqual([]);
  });

  it('does not search until the cashier enters a query', async () => {
    const hook = await renderHook(() => usePosItemSearch({ posProfile: 'POS-001', query: '   ' }));

    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(mockGetVunaMethod).not.toHaveBeenCalled();
  });

  it('does not make a catalogue request while network actions are disabled', async () => {
    const hook = await renderHook(() =>
      usePosItemSearch({ enabled: false, loadAll: true, posProfile: 'POS-001', query: 'item' }),
    );

    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(mockGetVunaMethod).not.toHaveBeenCalled();
  });

  it('shows bootstrap matches immediately, then includes matching items beyond the bootstrap limit', async () => {
    const items = [
      { actual_qty: 4, item_code: 'ERISTAR-001', item_name: 'Eristar Bleach 700ml', rate: 120 },
      { actual_qty: 2, item_code: 'BREAD-001', item_name: 'Bread', rate: 80 },
    ];
    const remote = { actual_qty: 2, item_code: 'ERISTAR-002', item_name: 'Eristar Bleach 500ml', rate: 80 };
    let resolveSearch: (items: typeof remote[]) => void = () => undefined;
    mockGetVunaMethod.mockImplementation(() => new Promise((resolve) => { resolveSearch = resolve; }));
    const hook = await renderHook(() =>
      usePosItemSearch({
        initialItems: items,
        loadAll: false,
        posProfile: 'POS-001',
        query: 'eristar',
      }),
    );

    expect(hook.result.current.items).toEqual([items[0]]);
    await act(async () => { resolveSearch([remote]); });
    await waitFor(() => expect(hook.result.current.items).toEqual([items[0], remote]));
    expect(hook.result.current.hasLoaded).toBe(true);
    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      'https://vuna.example.com', 'sid-1', 'vunapos.api.item.search_items',
      expect.objectContaining({ query: 'eristar' }), expect.any(AbortSignal),
    );
  });

  it('matches separated search words while keeping the server query broad enough to find them', async () => {
    const remote = { actual_qty: 2, item_code: 'ERISTAR-002', item_name: 'Eristar Bleach 500ml', rate: 80 };
    mockGetVunaMethod.mockResolvedValue([remote]);
    const hook = await renderHook(() => usePosItemSearch({
      initialItems: [], posProfile: 'POS-001', query: 'eristar 500ml',
    }));
    await waitFor(() => expect(hook.result.current.items).toEqual([remote]));
    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      'https://vuna.example.com', 'sid-1', 'vunapos.api.item.search_items',
      expect.objectContaining({ query: 'eristar' }), expect.any(AbortSignal),
    );
  });

  it('uses the server for an explicit customer context even when bootstrap rows exist', async () => {
    const bootstrapItem = {
      actual_qty: 4,
      item_code: 'MILK-001',
      item_name: 'Milk',
      rate: 120,
    };
    const customerItem = { ...bootstrapItem, rate: 135 };
    mockGetVunaMethod.mockResolvedValue([customerItem]);
    const hook = await renderHook(() =>
      usePosItemSearch({
        customer: 'CUST-001',
        initialItems: [bootstrapItem],
        loadAll: false,
        posProfile: 'POS-001',
        query: '',
      }),
    );

    await waitFor(() => expect(hook.result.current.items).toEqual([customerItem]));
    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      'https://vuna.example.com',
      'sid-1',
      'vunapos.api.item.search_items',
      expect.objectContaining({ customer: 'CUST-001', limit: 60, query: '' }),
      expect.any(AbortSignal),
    );
  });

  it('retains the last complete catalogue for local offline browsing', async () => {
    const items = [{ actual_qty: 4, item_code: 'CACHE-001', item_name: 'Cached item', rate: 120 }];
    mockGetVunaMethod.mockResolvedValue(items);
    const hook = await renderHook<
      ReturnType<typeof usePosItemSearch>,
      { enabled: boolean }
    >(
      ({ enabled }) =>
        usePosItemSearch({ enabled, loadAll: true, posProfile: 'POS-001', query: '' }),
      { initialProps: { enabled: true } },
    );

    await waitFor(() => expect(hook.result.current.cachedItems).toEqual(items));
    expect(mockGetVunaMethod).toHaveBeenCalledTimes(1);

    await hook.rerender({ enabled: false });
    expect(hook.result.current.cachedItems).toEqual(items);
    expect(mockGetVunaMethod).toHaveBeenCalledTimes(1);
  });

  it('loads the catalogue again with an explicitly selected permitted price list', async () => {
    mockGetVunaMethod.mockResolvedValue([{ actual_qty: 4, item_code: 'BAR-001', item_name: 'Wholesale item', rate: 90 }]);
    const hook = await renderHook(() => usePosItemSearch({ customer: 'CUST-001', loadAll: true, posProfile: 'POS-001', priceList: 'Wholesale', query: '' }));

    await waitFor(() => expect(hook.result.current.items[0]?.rate).toBe(90));
    expect(mockGetVunaMethod).toHaveBeenCalledWith('https://vuna.example.com', 'sid-1', 'vunapos.api.item.search_items', expect.objectContaining({
      customer: 'CUST-001',
      limit: 0,
      pos_profile: 'POS-001',
      price_list: 'Wholesale',
      query: '',
    }), expect.any(AbortSignal));
  });

  it('uses an unlimited empty-query request when loading the full catalogue', async () => {
    mockGetVunaMethod.mockResolvedValue([]);

    const hook = await renderHook(() =>
      usePosItemSearch({ loadAll: true, posProfile: 'POS-001', query: '' }),
    );

    await waitFor(() => expect(hook.result.current.hasLoaded).toBe(true));
    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      'https://vuna.example.com',
      'sid-1',
      'vunapos.api.item.search_items',
      expect.objectContaining({ limit: 0, pos_profile: 'POS-001', query: '' }),
      expect.any(AbortSignal),
    );
  });

  it('merges server fallback rows into the cached catalogue without dropping local rows', async () => {
    const localItem = {
      actual_qty: 4,
      item_code: 'LOCAL-001',
      item_name: 'Cached local item',
      rate: 120,
    };
    const fallbackItem = {
      actual_qty: 2,
      item_code: 'REMOTE-001',
      item_name: 'Server fallback item',
      rate: 80,
    };
    mockGetVunaMethod.mockResolvedValue([fallbackItem]);

    const hook = await renderHook(() =>
      usePosItemSearch({
        initialItems: [localItem],
        loadAll: true,
        posProfile: 'POS-001',
        query: '',
      }),
    );

    await waitFor(() =>
      expect(hook.result.current.items.map((item) => item.item_code)).toEqual([
        'LOCAL-001',
        'REMOTE-001',
      ]),
    );
  });
});
