// The SDK uses the store linked to this project. No token reaches the client.
// Preview and development builds must not modify the production catalog.
export function createProfileStore({get,put,head}) {
  const path=key=>'professions/v1/'+key+'.json';
  return {
    async read(key,afterConflict=false) {
      const file=await get(path(key),{access:'private',useCache:false,abortSignal:AbortSignal.timeout(2200)});
      if (!file) return null;
      if (file.statusCode!==200 || !file.blob.etag) throw new Error('Invalid profile metadata');
      const value=await new Response(file.stream).json();
      let etag=file.blob.etag;
      // GET supplies an HTTP ETag, whereas PUT expects the storage ETag.
      // After a conflict accept HEAD's representation only for the same version.
      if (afterConflict && head) {
        const metadata=await head(path(key),{abortSignal:AbortSignal.timeout(2200)});
        const normalize=tag=>tag.replace(/^W\//,'').replace(/^"|"$/g,'');
        if (normalize(metadata.etag)===normalize(etag)) etag=metadata.etag;
      }
      return {value,etag};
    },
    async write(key,value,etag) {
      try {
        await put(path(key),JSON.stringify(value),{
          access:'private',addRandomSuffix:false,contentType:'application/json',
          ...(etag ? {allowOverwrite:true,ifMatch:etag} : {allowOverwrite:false}),
          ...(value.savedAt ? {} : {ttlDays:7}),
          abortSignal:AbortSignal.timeout(2200),
        });
        return true;
      } catch (e) {
        if (e.name==='BlobPreconditionFailedError' || /already exists|precondition failed/i.test(e.message)) return false;
        throw e;
      }
    },
  };
}

export async function productionStore() {
  if (process.env.VERCEL_ENV!=='production') return null;
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    console.warn('Profession catalog: storage unavailable');
    return null;
  }
  try { return createProfileStore(await import('@vercel/blob')); }
  catch { console.warn('Profession catalog: SDK unavailable'); return null; }
}
