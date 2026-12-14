import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { RestaurantKitchenScreen } from "@/features/restaurant/screens/RestaurantKitchenScreen";

jest.mock("@shopify/flash-list", () => ({ FlashList: jest.requireActual("react-native").FlatList }));
jest.mock("expo-router", () => ({useIsFocused: () => true}));
jest.mock("@/features/restaurant/components/RestaurantAlerts", () => ({KitchenAlerts: () => null}));
jest.mock("@/features/restaurant/hooks/useSignedInUser", () => ({useSignedInUser: () => null}));
jest.mock("@/components/feedback/ToastProvider", () => ({useToast: () => ({error:jest.fn()})}));
const mockConnection = {companyUrl:"https://example.test", sessionId:"test"};
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant:()=>({posProfile:"Cafe",connection:mockConnection}),
}));
const mockBoard = jest.fn();
const mockAction = jest.fn();
jest.mock("@/features/restaurant/api/restaurantApi",()=>({
  getKitchenBoard:(...args:unknown[])=>mockBoard(...args),
  kitchenAction:(...args:unknown[])=>mockAction(...args),
}));

it("takes a ticket from cooking to pickup and only offers Serve when permitted", async()=>{
  let status = "Sent";
  let allowServe = false;
  const permissions = () => status === "Sent" ? ["Accept","Start"] : status === "Preparing" ? ["Ready","Serve"] : allowServe ? ["Serve"] : [];
  const ticket = () => ({ name:"KOT-1", sales_order:"SO-1", status, modified:status, station_label:"Grill", table_labels:"2",
    service_type:"Dine in",service_color:"#227744",placed_at:"2026-12-14 09:13:00",sent_at:new Date(Date.now()-125000).toISOString(),
    available_actions:permissions(), items:[{line_id:"dish",item_name:"Burger",qty:3,ready_qty:status==="Ready"?3:1,
      available_quantities:{Ready:status==="Preparing"?2:0},modifiers:[], note:"No onions"}] });
  mockBoard.mockImplementation(async(_,params)=>({stations:[{name:"G",station_name:"Grill",enabled:1}],has_more:false,
    pickup_count:status==="Ready"?1:0,tickets:(params.queue==="prepare"?["Sent","Preparing"].includes(status):status==="Ready")?[ticket()]:[]}));
  mockAction.mockImplementation(async(_,cmd)=>{status=({"Start cooking":"Preparing",Ready:"Ready",Serve:"Served"} as Record<string,string>)[cmd.action]});
  await render(<PaperProvider><RestaurantKitchenScreen/></PaperProvider>);
  const start = await screen.findByLabelText("Start cooking for Table 2, KOT-1");
  expect(screen.queryByRole("checkbox")).toBeNull();
  await fireEvent.press(start);
  await waitFor(()=>expect(screen.getByRole("checkbox")).toBeEnabled());
  expect(screen.getByText("Dine in")).toBeTruthy();
  expect(screen.getByText(new Date("2026-12-14T09:13:00").toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}))).toBeTruthy();
  expect(screen.getByLabelText(/In kitchen:/)).toBeTruthy();
  expect(screen.getByLabelText("Open ticket KOT-1")).toBeTruthy();
  expect(screen.queryByText("Serve")).toBeNull();
  await fireEvent.press(screen.getByRole("checkbox"));
  expect(mockAction.mock.lastCall?.[1]).toMatchObject({ticket:"KOT-1",action:"Ready",expected_modified:"Preparing",quantities:{dish:2}});
  await screen.findByText("Nothing to prepare");
  await fireEvent.press(screen.getByText("Ready for pickup (1)"));
  await screen.findByText("Burger");
  expect(screen.queryByText("Serve")).toBeNull();
  allowServe=true;
  await fireEvent.press(screen.getByText("Grill"));
  await fireEvent.press(await screen.findByText("Serve"));
  await screen.findByText("Nothing ready for pickup");
  expect(mockAction.mock.lastCall?.[1]).toMatchObject({ticket:"KOT-1",action:"Serve",expected_status:"Ready"});
  expect(mockBoard.mock.lastCall?.[1]).toMatchObject({station:"G",queue:"pickup",history:0,start:0});
});
