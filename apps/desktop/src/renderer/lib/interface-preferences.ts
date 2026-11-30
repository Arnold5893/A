import { useQuery } from '@tanstack/react-query';
import { api, queryClient } from './api';
export const shortcuts=['today','calendar','records','analytics','habits'] as const;
export type Shortcut=typeof shortcuts[number];
export const shortcutLabels:Record<Shortcut,string>={today:'Today',calendar:'日历',records:'总记录',analytics:'数据面板',habits:'习惯'};
export interface InterfacePreference {order:Shortcut[];hidden:Shortcut[]}
export const defaultInterface:InterfacePreference={order:[...shortcuts],hidden:[]};
export function useInterfacePreferences(){
 const query=useQuery({queryKey:['interface-preferences'],queryFn:async()=>{
   const value=await api<{settings:Partial<InterfacePreference>}|null>('preference',{contextKey:'interface'});
   const saved=value?.settings;
   return {order:[...(saved?.order??[]).filter(v=>shortcuts.includes(v)),...shortcuts.filter(v=>!saved?.order?.includes(v))],hidden:(saved?.hidden??[]).filter(v=>shortcuts.includes(v))};
 }});
 const save=async(value:InterfacePreference)=>{
   await api('savePreference',{contextKey:'interface',...value});
   queryClient.setQueryData(['interface-preferences'],value);
 };
 return {value:query.data??defaultInterface,save,ready:query.isSuccess};
}
