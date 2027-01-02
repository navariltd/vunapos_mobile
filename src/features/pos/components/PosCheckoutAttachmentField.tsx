import { useEffect, useRef, useState } from "react";
import { Keyboard, Modal, View } from "react-native";
import { Button, IconButton, Text } from "react-native-paper";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { postFrappeJsonMethod } from "@/services/frappeClient";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import type { PosCheckoutFieldDefinition } from "../types";
import { trackCheckoutUpload } from "../checkoutUploads";
import { Sheet } from "@/features/restaurant/components/Sheet";

export function PosCheckoutAttachmentField({field,value,disabled,invalid,onChange}: {
  field: PosCheckoutFieldDefinition;value:string;disabled?:boolean;invalid?:boolean;onChange:(value:string)=>void;
}) {
  const {companyUrl,sessionId}=useAppSession();
  const profile=useRootPosBootstrapSnapshot()?.data?.pos_profile.name;
  const {isOnline}=useNetworkStatus();
  const palette=useSellingPalette();
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[cameraOpen,setCameraOpen]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [sourceOpen,setSourceOpen]=useState(false);
  const [permission,requestPermission]=useCameraPermissions();
  const camera=useRef<CameraView>(null);
  const mounted=useRef(true), active=useRef<AbortController|null>(null), finish=useRef<(()=>void)|null>(null);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;active.current?.abort();finish.current?.();};},[]);
  const blocked=disabled || busy || !isOnline || !companyUrl || !sessionId || !profile;
  async function upload(file:{uri:string;name:string;mimeType?:string}) {
    if(blocked || active.current || !companyUrl || !sessionId || !profile)return;
    const ac=new AbortController();active.current=ac;
    const release=trackCheckoutUpload();finish.current=release;setBusy(true);setUploading(true);setError("");
    try {
      const body=new FormData();
      body.append("file", {uri:file.uri,name:file.name,type:file.mimeType || "application/octet-stream"} as unknown as Blob);
      body.append("pos_profile",profile);body.append("transaction_doctype",field.doctype);body.append("fieldname",field.fieldname);
      const result=await postFrappeJsonMethod<{file_url:string}>(companyUrl,sessionId,
        "vunapos.api.checkout_attachments.upload",body,ac.signal);
      if(!result.file_url?.startsWith("/private/files/"))throw Error("The server did not return a private attachment.");
      if(mounted.current && !ac.signal.aborted)onChange(result.file_url);
    } catch(e) {
      if(mounted.current)setError(e instanceof Error?e.message:"Upload failed. Please retry.");
    } finally {
      release();active.current=null;if(mounted.current){setBusy(false);setUploading(false);}
    }
  }
  async function choose() {
    try {
      const result=await DocumentPicker.getDocumentAsync({type:field.fieldtype==="Attach Image"?"image/*":["application/pdf","image/*"],copyToCacheDirectory:true,multiple:false});
      if(!result.canceled && mounted.current)await upload(result.assets[0]);
    } catch {if(mounted.current)setError("Could not open the file picker. Please retry.");}
  }
  async function takePhoto() {
    try {
      const allowed=permission?.granted || (await requestPermission()).granted;
      if(allowed)setCameraOpen(true);else setError("Allow camera access to take a photo, or choose a file.");
    } catch {setError("The camera is unavailable. Choose an image from your device instead.");}
  }
  async function capture() {
    if(busy)return;
    try {
      const photo=await camera.current?.takePictureAsync({quality:0.8});
      if(!photo)return;
      setCameraOpen(false);
      await upload({uri:photo.uri,name:"Attachment-"+Date.now()+".jpg",mimeType:"image/jpeg"});
    } catch {setError("Could not take the photo. Please retry.");}
  }
  async function openFile() {
    if(!companyUrl || !sessionId || !value.startsWith("/private/files/") || !FileSystem.cacheDirectory)return;
    setBusy(true);setError("");
    try {
      const name=value.split("/").pop()!.replace(/[^a-zA-Z0-9._-]/g,"_");
      const target=FileSystem.cacheDirectory+"checkout-"+Date.now()+"-"+name;
      const downloaded=await FileSystem.downloadAsync(new URL(value,companyUrl).toString(),target,
        {headers:{Cookie:`sid=${encodeURIComponent(sessionId)}`}});
      if(downloaded.status!==200)throw Error("This file could not be opened. Check your access and connection.");
      if(await Sharing.isAvailableAsync())await Sharing.shareAsync(downloaded.uri,{dialogTitle:"Open attachment"});
      else throw Error("No application is available to open this attachment.");
    } catch(e) {if(mounted.current)setError(e instanceof Error?e.message:"Could not open the attachment.");}
    finally {if(mounted.current)setBusy(false);}
  }
  const filename=value.split("/").pop() || "";
  return <View style={{gap:8,borderWidth:1,borderColor:invalid?palette.error:palette.border,borderRadius:8,padding:12}}>
    {!!value && <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
      <Text style={{flex:1,color:palette.onSurface}}>{filename}</Text>
      <IconButton icon="close" accessibilityLabel={"Remove "+field.label} disabled={blocked} onPress={()=>onChange("")}/>
    </View>}
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>
      <Button mode="outlined" icon="paperclip" accessibilityHint={invalid?"This field is required.":undefined} disabled={Boolean(blocked)} onPress={()=>{Keyboard.dismiss();setSourceOpen(true);}}>{value?"Replace file":"Attach file"}</Button>
      {!!value && <Button disabled={Boolean(blocked)} onPress={()=>void openFile()}>Open file</Button>}
    </View>
    {busy && <Text accessibilityRole="progressbar">Working…</Text>}
    {uploading && <Button onPress={()=>active.current?.abort()}>Cancel upload</Button>}
    {!isOnline && <Text>Reconnect to attach a file.</Text>}
    {!!error && <Text accessibilityRole="alert" style={{color:palette.error}}>{error}</Text>}
    {sourceOpen && <Sheet visible title="Attach file" maxWidth={440} onClose={()=>setSourceOpen(false)}>
      <Button mode="outlined" icon="camera-outline" disabled={Boolean(blocked)} onPress={()=>{setSourceOpen(false);void takePhoto();}}>Take photo</Button>
      <Button mode="outlined" icon="folder-outline" disabled={Boolean(blocked)} onPress={()=>{setSourceOpen(false);void choose();}}>Choose file</Button>
    </Sheet>}
    {cameraOpen && <Modal visible onRequestClose={()=>setCameraOpen(false)}>
      <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
        <View style={{flexDirection:"row",alignItems:"center",padding:8}}>
          <IconButton icon="arrow-left" accessibilityLabel="Cancel photo" onPress={()=>setCameraOpen(false)}/>
          <Text variant="titleMedium">Take photo</Text>
        </View>
        <CameraView ref={camera} style={{flex:1}} facing="back"/>
        <Button mode="contained" onPress={()=>void capture()} style={{margin:16}}>Take photo</Button>
      </SafeAreaView>
    </Modal>}
  </View>;
}
