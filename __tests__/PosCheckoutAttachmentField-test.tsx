import { act, fireEvent, render } from "@testing-library/react-native";
import * as DocumentPicker from "expo-document-picker";
import { postFrappeJsonMethod } from "@/services/frappeClient";
import { PosCheckoutAttachmentField } from "@/features/pos/components/PosCheckoutAttachmentField";
import { getPendingCheckoutUploads } from "@/features/pos/checkoutUploads";

jest.mock("@/features/auth/AppSessionProvider",()=>({useAppSession:()=>({companyUrl:"https://local.example.test",sessionId:"sid"})}));
jest.mock("@/services/NetworkStatusProvider",()=>({useNetworkStatus:()=>({isOnline:true})}));
jest.mock("@/sync/PosBootstrapSnapshot",()=>({useRootPosBootstrapSnapshot:()=>({data:{pos_profile:{name:"Till"}}})}));
jest.mock("@/theme/useSellingPalette",()=>({useSellingPalette:()=>({border:"gray",onSurface:"black",background:"white",error:"red"})}));
jest.mock("expo-document-picker",()=>({getDocumentAsync:jest.fn()}));
jest.mock("expo-camera",()=>({CameraView:()=>null,useCameraPermissions:()=>[{granted:true},jest.fn()]}));
jest.mock("expo-file-system/legacy",()=>({cacheDirectory:"file:///cache/",downloadAsync:jest.fn()}));
jest.mock("expo-sharing",()=>({isAvailableAsync:jest.fn(),shareAsync:jest.fn()}));
jest.mock("@/services/frappeClient",()=>({postFrappeJsonMethod:jest.fn()}));
jest.mock("@/features/restaurant/components/Sheet",()=>({Sheet:({children,onClose}:{children:React.ReactNode;onClose:()=>void})=>{
  const {View,Pressable,Text}=jest.requireActual("react-native");
  return <View><Pressable accessibilityLabel="Close attachment options" onPress={onClose}><Text>Cancel</Text></Pressable>{children}</View>;
}}));
const choose=jest.mocked(DocumentPicker.getDocumentAsync),write=jest.mocked(postFrappeJsonMethod);
const field={doctype:"Sales Order" as const,fieldname:"portal_po_document",fieldtype:"Attach",label:"LPO attachment",required:false};
beforeEach(()=>{jest.clearAllMocks();choose.mockResolvedValue({canceled:false,assets:[{uri:"file:///cache/LPO.pdf",name:"LPO.pdf",mimeType:"application/pdf",lastModified:0}]});});

it("opens one attachment chooser without uploading and can dismiss it",async()=>{
  const change=jest.fn();
  const screen=await render(<PosCheckoutAttachmentField field={field} value="" onChange={change}/>);
  expect(screen.queryByText("Choose file")).toBeNull();
  expect(screen.queryByText("Take photo")).toBeNull();
  await fireEvent.press(screen.getByText("Attach file"));
  expect(screen.getByText("Choose file")).toBeTruthy();
  expect(screen.getByText("Take photo")).toBeTruthy();
  expect(choose).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Close attachment options"));
  expect(screen.queryByText("Choose file")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it("opens the camera only after choosing Take photo",async()=>{
  const screen=await render(<PosCheckoutAttachmentField field={field} value="" onChange={jest.fn()}/>);
  await fireEvent.press(screen.getByText("Attach file"));
  await fireEvent.press(screen.getByText("Take photo"));
  expect(screen.getByLabelText("Cancel photo")).toBeTruthy();
  expect(screen.queryByText("Choose file")).toBeNull();
  expect(choose).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
});

it("stages a private upload without saving or submitting an order and locks checkout while uploading",async()=>{
  let resolve!:(value:unknown)=>void;
  write.mockImplementation(()=>new Promise(done=>{resolve=done;}));
  const change=jest.fn();
  const screen=await render(<PosCheckoutAttachmentField field={field} value="" onChange={change}/>);
  await fireEvent.press(screen.getByText("Attach file"));
  await fireEvent.press(screen.getByText("Choose file"));
  expect(getPendingCheckoutUploads()).toBe(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0][2]).toBe("vunapos.api.checkout_attachments.upload");
  expect(write.mock.calls[0][3]).toBeInstanceOf(FormData);
  expect(change).not.toHaveBeenCalled();
  await act(async()=>resolve({file_url:"/private/files/LPO.pdf"}));
  expect(change).toHaveBeenCalledWith("/private/files/LPO.pdf");
  expect(getPendingCheckoutUploads()).toBe(0);
});

it("removes only the selected field value without a server save or delete",async()=>{
  const change=jest.fn();
  const screen=await render(<PosCheckoutAttachmentField field={field} value="/private/files/LPO.pdf" onChange={change}/>);
  await fireEvent.press(screen.getByLabelText("Remove LPO attachment"));
  expect(change).toHaveBeenCalledWith("");
  expect(write).not.toHaveBeenCalled();
});

it("retains the original attachment if replacement fails",async()=>{
  write.mockRejectedValue(new Error("Connection lost"));
  const change=jest.fn();
  const screen=await render(<PosCheckoutAttachmentField field={field} value="/private/files/Original.pdf" onChange={change}/>);
  await fireEvent.press(screen.getByText("Replace file"));
  await fireEvent.press(screen.getByText("Choose file"));
  expect(screen.getByText("Connection lost")).toBeTruthy();
  expect(screen.getByText("Original.pdf")).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  expect(getPendingCheckoutUploads()).toBe(0);
});

it("does nothing when the device picker is cancelled",async()=>{
  choose.mockResolvedValue({canceled:true,assets:null});
  const change=jest.fn();
  const screen=await render(<PosCheckoutAttachmentField field={field} value="" onChange={change}/>);
  await fireEvent.press(screen.getByText("Attach file"));
  await fireEvent.press(screen.getByText("Choose file"));
  expect(change).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
});
