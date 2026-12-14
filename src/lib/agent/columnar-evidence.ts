/** Lossless, explicit tabular encoding for known financial tool result fields.
 * Preserve every value, date, key and row order. Heterogeneous rows are left untouched.
 */
type Table={encoding:"columnar-v1";columns:string[];rows:unknown[][]};
function packRows(value:unknown):unknown{
 if(!Array.isArray(value)||value.length<2)return value;
 const first=value[0];
 if(!first||typeof first!=="object"||Array.isArray(first))return value;
 const columns=Object.keys(first);
 if(!columns.length||!value.every(r=>r&&typeof r==="object"&&!Array.isArray(r)&&Object.keys(r).length===columns.length&&columns.every(k=>Object.prototype.hasOwnProperty.call(r,k))))return value;
 const table:Table={encoding:"columnar-v1",columns,rows:value.map(r=>columns.map(k=>r[k]))};
 return JSON.stringify(table).length<JSON.stringify(value).length?table:value;
}
export function unpackRows(value:unknown):unknown{
 if(!value||typeof value!=="object"||Array.isArray(value)||!("encoding" in value)||value.encoding!=="columnar-v1")return value;
 const table=value as Table;
 return table.rows.map(row=>Object.fromEntries(table.columns.map((k,i)=>[k,row[i]])));
}
export function packToolEvidence(name:string,raw:string):string{
 try{
  const data=JSON.parse(raw);
  if(!data||typeof data!=="object"||Array.isArray(data)||"error" in data||data.available===false)return raw;
  if(name==="get_company_fundamentals"){
   for(const k of ["annual","quarterly"]){
    const series=data[k];if(series&&typeof series==="object"&&!Array.isArray(series))data[k]=Object.fromEntries(Object.entries(series).map(([key,rows])=>[key,packRows(rows)]));
   }
  }else if(name==="get_price_history"){if(Array.isArray(data.weekly_closes))data.weekly_closes=packRows(data.weekly_closes);}
  else return raw;
  const packed=JSON.stringify(data);
  return packed.length<raw.length?packed:raw;
 }catch{return raw;}
}
