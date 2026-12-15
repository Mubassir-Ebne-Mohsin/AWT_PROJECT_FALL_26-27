"use client";
import { useEffect, useRef } from "react";
import { confirmDraftNavigation, registerDraftGuard } from "@/lib/draft-navigation";

/** Shared shell/command-palette guard plus reload and supported browser traversal. */
export function useDraftProtection(dirty: boolean, hasUnconfirmedRequest: () => boolean) {
  const latest=useRef({dirty,hasUnconfirmedRequest});
  useEffect(()=>{latest.current={dirty,hasUnconfirmedRequest};},[dirty,hasUnconfirmedRequest]);
  useEffect(()=>{
    const unsettled=()=>latest.current.dirty||latest.current.hasUnconfirmedRequest();
    const unregister=registerDraftGuard(unsettled);
    const unload=(event:BeforeUnloadEvent)=>{if(unsettled()){event.preventDefault();event.returnValue="";}};
    // Chromium's Navigation API can cancel a Back/Forward transition before Next changes the page.
    // Other engines retain reload + link/command protection; traversal support is separately tested.
    const navigation=(window as unknown as {navigation?:EventTarget}).navigation;
    const traverse=(event:Event)=>{const e=event as Event&{navigationType?:string;destination?:{url:string}};if(e.navigationType==='traverse'&&e.cancelable&&e.destination&&!confirmDraftNavigation(e.destination.url))e.preventDefault();};
    window.addEventListener('beforeunload',unload);navigation?.addEventListener('navigate',traverse);
    return ()=>{unregister();window.removeEventListener('beforeunload',unload);navigation?.removeEventListener('navigate',traverse);};
  },[]);
}
