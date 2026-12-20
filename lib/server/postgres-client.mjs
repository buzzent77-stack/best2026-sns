export function adaptPostgresClient(client){
 const query=async(sql,params)=>{
  const result=await client.query(sql,params);
  return {...result,rows:result.rows?.map(row=>Object.fromEntries(
   Object.entries(row).map(([key,value])=>[key,value instanceof Date?value.toISOString():value])
  ))??[]};
 };
 return {
  query,
  exec:sql=>query(sql),
  async transaction(run){
   await query("begin");
   try{
    const result=await run({query});
    await query("commit");
    return result;
   }catch(error){
    await query("rollback");
    throw error;
   }
  },
  close:()=>client.end(),
 };
}
