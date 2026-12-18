import {AlignLeft,CalendarDays,CircleDot,Clock,FileText,Hash,Link2,ListChecks,SquareCheck,Tag} from 'lucide-react';
import type {PropertyKind} from '../../../../../packages/records/properties.js';

/**
 * 属性行左侧的小图标：类型一眼可辨，详情页用图标代替重复的字段名说明。
 * 图标只由类型决定，改名或调整顺序不会影响它。
 */
const icons:Record<PropertyKind,typeof AlignLeft>={
 text:AlignLeft,number:Hash,date:CalendarDays,duration:Clock,checkbox:SquareCheck,
 select:CircleDot,multi:ListChecks,tags:Tag,url:Link2,relation:FileText
};

export function PropertyIcon({kind,size=15}:{kind:PropertyKind;size?:number}){
 const Icon=icons[kind]??AlignLeft;
 return <Icon size={size} className="property-icon" aria-hidden="true"/>;
}
