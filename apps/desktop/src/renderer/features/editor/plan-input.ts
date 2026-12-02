/** Native composition confirmations must never become editor commands. */
export function planInputAction(key:string,shift:boolean,composing:boolean,text:string,atEnd:boolean):'native'|'next'|'exit'{
 if(composing)return 'native';
 if(key==='Enter'&&!shift)return text.trim()?'next':'exit';
 if(key==='ArrowDown'&&atEnd)return 'exit';
 return 'native';
}
