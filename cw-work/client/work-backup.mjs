/* Portable complete workspaces: ZIP STORE, one bounded JSON manifest, and
 * separate original file entries. No archive extraction or filesystem writes. */
import {validatePayload,assetRefs,LIMITS} from '../adapters/index.mjs';

const utf8=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const MANIFEST='manifest.json',PREFIX='files/';
const MAX_MANIFEST=LIMITS.jsonBytes+2*1024*1024;
const MAX_ENTRIES=LIMITS.assets+1,MAX_DIRECTORY=MAX_ENTRIES*100;
const MAX_ARCHIVE=LIMITS.totalAssetBytes+MAX_MANIFEST+MAX_ENTRIES*160+22;
const CHUNK=1024*1024;
const CRC_TABLE=new Uint32Array(256);
for(let i=0;i<256;i++){let c=i;for(let bit=0;bit<8;bit++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;CRC_TABLE[i]=c>>>0;}
const check=(ok,message)=>{if(!ok)throw Error(message);};
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
function exact(value,keys,label){check(plain(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key)),`Invalid ${label}.`);}
function crcStep(crc,bytes){for(let i=0;i<bytes.length;i++)crc=CRC_TABLE[(crc^bytes[i])&255]^(crc>>>8);return crc>>>0;}
async function crcBlob(blob){let crc=0xffffffff;for(let start=0;start<blob.size;start+=CHUNK){const bytes=new Uint8Array(await blob.slice(start,Math.min(start+CHUNK,blob.size)).arrayBuffer());crc=crcStep(crc,bytes);}return (crc^0xffffffff)>>>0;}
const crcBytes=bytes=>(crcStep(0xffffffff,bytes)^0xffffffff)>>>0;
function buffer(size){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
function localHeader(entry){
  const name=utf8.encode(entry.name),{bytes,view}=buffer(30+name.length);
  view.setUint32(0,0x04034b50,true);view.setUint16(4,10,true);view.setUint16(6,0,true);view.setUint16(8,0,true);view.setUint16(10,0,true);view.setUint16(12,33,true);
  view.setUint32(14,entry.crc,true);view.setUint32(18,entry.blob.size,true);view.setUint32(22,entry.blob.size,true);view.setUint16(26,name.length,true);view.setUint16(28,0,true);bytes.set(name,30);return bytes;
}
function directoryHeader(entry){
  const name=utf8.encode(entry.name),{bytes,view}=buffer(46+name.length);
  view.setUint32(0,0x02014b50,true);view.setUint16(4,20,true);view.setUint16(6,10,true);view.setUint16(8,0,true);view.setUint16(10,0,true);view.setUint16(12,0,true);view.setUint16(14,33,true);
  view.setUint32(16,entry.crc,true);view.setUint32(20,entry.blob.size,true);view.setUint32(24,entry.blob.size,true);view.setUint16(28,name.length,true);view.setUint16(30,0,true);view.setUint16(32,0,true);view.setUint16(34,0,true);view.setUint16(36,0,true);view.setUint32(38,0,true);view.setUint32(42,entry.offset,true);bytes.set(name,46);return bytes;
}
function endRecord(count,size,offset){const {bytes,view}=buffer(22);view.setUint32(0,0x06054b50,true);view.setUint16(8,count,true);view.setUint16(10,count,true);view.setUint32(12,size,true);view.setUint32(16,offset,true);return bytes;}
function checkedPayload(payload,adapterId){
  check(plain(payload)&&typeof payload.appId==='string'&&payload.adapterId===adapterId,'Choose a complete workspace backup from this app.');
  validatePayload(payload.appId,payload);return assetRefs(payload);
}
function filename(index){return PREFIX+String(index).padStart(4,'0')+'.bin';}

export async function encodeWorkspaceBackup(snapshot){
  check(plain(snapshot)&&plain(snapshot.payload)&&Array.isArray(snapshot.assets),'This workspace could not be prepared for backup.');
  const refs=checkedPayload(snapshot.payload,snapshot.payload.adapterId),sources=new Map();
  check(snapshot.assets.length===refs.length&&snapshot.assets.length<=LIMITS.assets,'The backup must include every referenced original file exactly once.');
  for(const asset of snapshot.assets){
    check(plain(asset)&&typeof asset.localKey==='string'&&!sources.has(asset.localKey)&&asset.blob instanceof Blob,'The backup contains a missing or duplicate original file.');
    sources.set(asset.localKey,asset);
  }
  let total=0;
  const assets=refs.map((ref,i)=>{
    const source=sources.get(ref.key);
    check(source&&source.blob.size===ref.size&&source.mime===ref.mime&&source.name===ref.name,'An original file does not match its workspace reference.');
    check(ref.size<=LIMITS.assetBytes,'An original file is too large for this backup.');total+=ref.size;
    return {key:ref.key,entry:filename(i),mime:ref.mime,name:ref.name,size:ref.size};
  });
  check(total<=LIMITS.totalAssetBytes,'This workspace contains too much file data for one backup.');
  const manifest={schema:'cw-workspace-backup',version:2,payload:snapshot.payload,assets};
  const manifestBlob=new Blob([JSON.stringify(manifest)],{type:'application/json'});
  check(manifestBlob.size<=MAX_MANIFEST,'The workspace manifest is too large.');
  const entries=[{name:MANIFEST,blob:manifestBlob},...assets.map(asset=>({name:asset.entry,blob:sources.get(asset.key).blob}))];
  const parts=[];let offset=0;
  for(const entry of entries){entry.crc=await crcBlob(entry.blob);entry.offset=offset;const header=localHeader(entry);parts.push(header,entry.blob);offset+=header.length+entry.blob.size;}
  const directory=entries.map(directoryHeader),directorySize=directory.reduce((sum,part)=>sum+part.length,0);
  check(offset+directorySize+22<=MAX_ARCHIVE,'This workspace archive exceeds the supported limit.');
  return new Blob([...parts,...directory,endRecord(entries.length,directorySize,offset)],{type:'application/zip'});
}

async function sliceBytes(file,start,size,max){
  check(Number.isSafeInteger(start)&&Number.isSafeInteger(size)&&start>=0&&size>=0&&size<=max&&start+size<=file.size,'The backup contains an invalid entry length.');
  return new Uint8Array(await file.slice(start,start+size).arrayBuffer());
}
function nameFrom(bytes){let name;try{name=decoder.decode(bytes);}catch{throw Error('The backup contains an unreadable entry name.');}check(name===MANIFEST||/^files\/\d{4}\.bin$/.test(name),'The backup contains an unexpected entry name.');return name;}
function integer32(view,at){return view.getUint32(at,true);}

export async function decodeWorkspaceBackup(file,adapterId){
  check(file instanceof Blob&&file.size>=22&&file.size<=MAX_ARCHIVE,'Choose a supported complete workspace ZIP backup.');
  check(typeof adapterId==='string'&&adapterId.length<=100,'Choose the destination app for this backup.');
  // Our format has no archive comment, disk spanning, compression, ZIP64,
  // encryption, data descriptors, extra fields, or unlisted bytes.
  const endBytes=await sliceBytes(file,file.size-22,22,22),end=new DataView(endBytes.buffer);
  check(integer32(end,0)===0x06054b50&&end.getUint16(4,true)===0&&end.getUint16(6,true)===0&&end.getUint16(20,true)===0,'This is not a supported complete workspace ZIP backup.');
  const count=end.getUint16(10,true),directorySize=integer32(end,12),directoryOffset=integer32(end,16);
  check(count>=1&&count<=MAX_ENTRIES&&count===end.getUint16(8,true)&&directorySize<=MAX_DIRECTORY&&directoryOffset+directorySize+22===file.size,'The backup directory is incomplete or unsupported.');
  const directoryBytes=await sliceBytes(file,directoryOffset,directorySize,MAX_DIRECTORY),directory=new DataView(directoryBytes.buffer),entries=new Map();
  let cursor=0;
  for(let index=0;index<count;index++){
    check(cursor+46<=directoryBytes.length&&integer32(directory,cursor)===0x02014b50,'The backup directory contains an invalid entry.');
    const needed=directory.getUint16(cursor+6,true),flags=directory.getUint16(cursor+8,true),method=directory.getUint16(cursor+10,true),crc=integer32(directory,cursor+16),compressed=integer32(directory,cursor+20),size=integer32(directory,cursor+24);
    const nameLength=directory.getUint16(cursor+28,true),extra=directory.getUint16(cursor+30,true),comment=directory.getUint16(cursor+32,true),disk=directory.getUint16(cursor+34,true),external=integer32(directory,cursor+38),offset=integer32(directory,cursor+42);
    check(needed===10&&flags===0&&method===0&&compressed===size&&extra===0&&comment===0&&disk===0&&external===0&&nameLength>=1&&nameLength<=32&&cursor+46+nameLength<=directoryBytes.length,'The backup uses unsupported entry features.');
    const name=nameFrom(directoryBytes.subarray(cursor+46,cursor+46+nameLength));
    check(!entries.has(name),'The backup contains duplicate entries.');
    check(size<=(name===MANIFEST?MAX_MANIFEST:LIMITS.assetBytes)&&offset<directoryOffset,'A backup entry is too large or out of bounds.');
    const headerBytes=await sliceBytes(file,offset,30,30),header=new DataView(headerBytes.buffer);
    check(integer32(header,0)===0x04034b50&&header.getUint16(4,true)===needed&&header.getUint16(6,true)===0&&header.getUint16(8,true)===0&&integer32(header,14)===crc&&integer32(header,18)===size&&integer32(header,22)===size&&header.getUint16(26,true)===nameLength&&header.getUint16(28,true)===0,'The backup entry header does not match its directory.');
    const localName=nameFrom(await sliceBytes(file,offset+30,nameLength,32));check(localName===name,'The backup contains mismatched entry names.');
    const dataOffset=offset+30+nameLength,dataEnd=dataOffset+size;check(dataEnd<=directoryOffset,'A backup entry overlaps its directory.');
    entries.set(name,{name,size,crc,offset,dataOffset,dataEnd,blob:file.slice(dataOffset,dataEnd)});cursor+=46+nameLength;
  }
  check(cursor===directoryBytes.length&&entries.has(MANIFEST),'The backup manifest or directory is incomplete.');
  let expectedOffset=0;
  for(const entry of [...entries.values()].sort((a,b)=>a.offset-b.offset)){check(entry.offset===expectedOffset,'The backup contains overlapping or unlisted entries.');expectedOffset=entry.dataEnd;}
  check(expectedOffset===directoryOffset,'The backup contains unlisted entry data.');
  const manifestEntry=entries.get(MANIFEST),manifestBytes=await sliceBytes(file,manifestEntry.dataOffset,manifestEntry.size,MAX_MANIFEST);
  check(crcBytes(manifestBytes)===manifestEntry.crc,'The backup manifest failed its integrity check.');
  let manifest;try{manifest=JSON.parse(decoder.decode(manifestBytes));}catch{throw Error('The backup manifest is not readable JSON.');}
  exact(manifest,['schema','version','payload','assets'],'backup manifest');
  check(manifest.schema==='cw-workspace-backup'&&manifest.version===2&&Array.isArray(manifest.assets),'Choose a current complete workspace ZIP backup.');
  const refs=checkedPayload(manifest.payload,adapterId),byKey=new Map(refs.map(ref=>[ref.key,ref]));
  check(manifest.assets.length===refs.length&&entries.size===refs.length+1,'The backup has missing or extra original-file entries.');
  const assets=new Map();let total=0;
  for(let index=0;index<manifest.assets.length;index++){
    const asset=manifest.assets[index];exact(asset,['key','entry','mime','name','size'],'backup file manifest');
    const ref=byKey.get(asset.key),entry=entries.get(asset.entry);
    check(ref&&!assets.has(asset.key)&&asset.entry===filename(index)&&entry&&asset.size===ref.size&&entry.size===ref.size&&asset.mime===ref.mime&&asset.name===ref.name,'An original file is missing, duplicated, or does not match its workspace reference.');
    total+=entry.size;check(total<=LIMITS.totalAssetBytes,'The backup contains too much original file data.');
    check(await crcBlob(entry.blob)===entry.crc,`The original file “${asset.name}” failed its integrity check.`);
    assets.set(asset.key,entry.blob.slice(0,entry.size,asset.mime));
  }
  return {payload:manifest.payload,assets};
}

export const WORKSPACE_BACKUP_LIMITS=Object.freeze({fileBytes:LIMITS.assetBytes,totalAssetBytes:LIMITS.totalAssetBytes,metadataBytes:LIMITS.jsonBytes,manifestBytes:MAX_MANIFEST,archiveBytes:MAX_ARCHIVE,files:LIMITS.assets});
