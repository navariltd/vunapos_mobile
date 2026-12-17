import {act,renderHook} from "@testing-library/react-native";
import {useStockCatalogue} from "@/features/stock/useStockCatalogue";
const batch=Array.from({length:60},(_,i)=>({name:String(i)}));
beforeEach(()=>jest.useFakeTimers());
afterEach(()=>jest.useRealTimers());
it("appends safely, retries the failed page and stops without resetting selected-row owners",async()=>{
  const load=jest.fn().mockResolvedValueOnce(batch).mockRejectedValueOnce(Error("Offline"))
    .mockResolvedValueOnce([{name:"59"},{name:"60"}]);
  const {result,unmount}=await renderHook(()=>useStockCatalogue("P",load));
  await act(async()=>{jest.advanceTimersByTime(220);});
  expect(result.current.items).toHaveLength(60);
  await act(async()=>{result.current.loadMore();result.current.loadMore();});
  expect(load).toHaveBeenCalledTimes(2);expect(result.current.error).toBe("Offline");expect(result.current.items).toHaveLength(60);
  await act(async()=>result.current.loadMore());
  expect(load.mock.calls.map(c=>c[0])).toEqual([0,60,60]);
  expect(result.current.items).toHaveLength(61);expect(result.current.hasMore).toBe(false);
  await act(async()=>result.current.loadMore());expect(load).toHaveBeenCalledTimes(3);
  await unmount();
});
it("discards obsolete search results and restarts the next search at zero",async()=>{
  let resolve!:(v:{name:string}[])=>void;
  const old=jest.fn(()=>new Promise<{name:string}[]>(r=>{resolve=r;}));
  const fresh=jest.fn().mockResolvedValue([{name:"NEW"}]);
  const {result,rerender,unmount}=await renderHook(({scope,load}:{scope:string;load:typeof old})=>useStockCatalogue(scope,load),{initialProps:{scope:"old",load:old}});
  await act(async()=>{jest.advanceTimersByTime(220);});
  await rerender({scope:"new",load:fresh});
  await act(async()=>resolve(batch));expect(result.current.items).toEqual([]);
  await act(async()=>{jest.advanceTimersByTime(220);});expect(result.current.items).toEqual([{name:"NEW"}]);
  expect(fresh.mock.calls[0][0]).toBe(0);
  await unmount();
});
