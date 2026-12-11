/** A daily plan's date is immutable; only its description is editable. */
export function dailyPlanDescription(title:string,date:string):string {
 return title.startsWith(date)?title.slice(date.length).replace(/^\s*[·—-]?\s*/, '').trim():title.trim();
}
export function dailyPlanTitle(date:string,description=''):string {
 const suffix=dailyPlanDescription(description,date);
 return suffix?`${date} · ${suffix}`:date;
}
