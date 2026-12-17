import {describe,it,expect} from 'vitest';
import {PAIRS} from '../../apps/desktop/src/renderer/features/editor/markdown-input.js';

const match=(mark:string,text:string)=>{
 const rule=PAIRS.find(item=>item.mark===mark)!;
 const result=rule.find.exec(text);
 return result?{full:result[1],content:result[result.length-1]}:null;
};

describe('行内 Markdown 的成对符号输入',()=>{
 it('单等号与普通比较式保持原文，不会被当成格式',()=>{
  for(const text of ['a = b','1 == 1','x = y = z','=','==','==='])expect(match('highlight',text)).toBeNull();
 });

 it('完整成对的高亮、粗体、删除线在闭合符号输入后转换',()=>{
  expect(match('highlight','==高亮==')).toEqual({full:'==高亮==',content:'高亮'});
  expect(match('bold','**粗体**')).toEqual({full:'**粗体**',content:'粗体'});
  expect(match('strike','~~删除~~')).toEqual({full:'~~删除~~',content:'删除'});
 });

 it('单独的标记对不触发空格式转换',()=>{
  for(const [mark,pair] of [['highlight','===='],['bold','****'],['strike','~~~~'],['italic','**'],['code','``']] as const)expect(match(mark,pair)).toBeNull();
 });

 it('粗体不会被斜体规则误伤，斜体仍可用',()=>{
  expect(match('italic','**粗体**')).toBeNull();
  expect(match('italic','*斜体*')).toEqual({full:'*斜体*',content:'斜体'});
 });

 it('同一行里已闭合的高亮后面还能继续写文字',()=>{
  expect(match('highlight','前 ==高亮==')).toEqual({full:'==高亮==',content:'高亮'});
 });
});
