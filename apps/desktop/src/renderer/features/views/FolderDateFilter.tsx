import {useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {ListFilter} from 'lucide-react';
import type {RecordDateFilter} from '../../../../../../packages/records/date-filter.js';
import {IconButton} from '../../components/ui';
import {DateRangeFilterPanel} from '../../components/DateRangeFilterPanel';
export function FolderDateFilter({value,onChange,currentDate}:{value:RecordDateFilter;onChange:(value:RecordDateFilter)=>void;currentDate:string}){
 const [open,setOpen]=useState(false);
 return <Popover.Root open={open} onOpenChange={setOpen}><Popover.Trigger asChild><IconButton label="筛选文档" active={value.mode!=='all'}><ListFilter size={17}/></IconButton></Popover.Trigger><Popover.Portal><Popover.Content className="popover date-range-filter-popover" aria-label="文档日期筛选" side="bottom" align="end" sideOffset={8} collisionPadding={8}><DateRangeFilterPanel value={value} currentDate={currentDate} onChange={onChange}/></Popover.Content></Popover.Portal></Popover.Root>;
}
