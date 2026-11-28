// One identity/navigation registry. Availability is always decided by server
// configuration and verified entitlements, never by this public list.
const entries = [
  ['portfolio','Portfolio Studio','https://portfolio-studio-coherenceworks.netlify.app/'],
  ['frame','Frame Studio','https://frame-studio-coherenceworks.netlify.app/'],
  ['pause','Pause & Notice','https://pause-and-notice-studio.netlify.app/studio.html'],
  ['talk','Talk Tuner','https://talk-tuner-coherenceworks.netlify.app/#home'],
  ['song','SongBridge','https://songbridgelearning.com/'],
  ['soundboard','SongBridge Soundboard','https://songbridge-soundboard.netlify.app/'],
  ['cultivation','Conditions Cultivation Suite','https://coherenceworks-app-collection.netlify.app/#apps'],
  ['mtss','MTSS · Connected Support','https://mtss-connected-support-pilot.netlify.app/'],
  ['manyways','Many Ways We Know and Show','https://many-ways-we-know-and-show.netlify.app/'],
  ['reading','Reading Studio','https://reading-studio-coherenceworks.netlify.app/'],
  ['plc','Conditions Field PLC','https://conditions-field-plc.netlify.app/'],
  ['mariposa','Mariposa Phoenix Spark','https://mariposa-phoenix-spark.netlify.app/'],
  ['leadership','Leadership Dashboard','https://principal-leadership-dashboard.netlify.app/'],
  ['restorative','A Community of Care','https://community-of-care.netlify.app/'],
  ['metrics','Material Metrics','https://material-metrics-coherenceworks.netlify.app/'],
  ['score','Score the Field','https://score-the-field.netlify.app/studio.html'],
  ['personal_studio','Personal Studio','https://coherence-works-personal-studio.netlify.app/']
];
export const APP_REGISTRY = Object.freeze(Object.fromEntries(entries.map(([id,name,href]) => [id,Object.freeze({id,name,href})])));
export const APP_IDS = Object.freeze(entries.map(([id]) => id));
export const CATALOG_APP_IDS = Object.freeze(APP_IDS.filter(id => id !== 'personal_studio'));
export const APP_CATALOG = Object.freeze(CATALOG_APP_IDS.map(id => APP_REGISTRY[id]));
export const APP_NAMES = Object.freeze(Object.fromEntries(APP_CATALOG.map(({id,name}) => [id,name])));
export const ACCOUNT_URL = 'https://coherenceworks-app-collection.netlify.app/account/';
export const STUDIO_URL = APP_REGISTRY.personal_studio.href;
export const ADAPTER_SOURCES = Object.freeze({
  'cultivation.joy':{appId:'cultivation',name:'Joy in Practice',href:'https://joy-conditions-coherenceworks.netlify.app/'},
  'cultivation.belonging':{appId:'cultivation',name:'Belonging in Practice',href:'https://belonging-in-practice.netlify.app/'},
  'cultivation.agency':{appId:'cultivation',name:'Agency in Practice',href:'https://agency-in-practice.netlify.app/'},
  'cultivation.stewardship':{appId:'cultivation',name:'Stewardship in Practice',href:'https://stewardship-conditions-coherenceworks.netlify.app/'},
  'mariposa.reader':{appId:'mariposa',name:'Mariposa Reading Room',href:'https://mariposa-story.netlify.app/#cover'},
  'song.world':{appId:'song',name:'SongBridge In the World',href:null,sourceStatus:'address-needs-verification'},
  'leadership.pilot':{appId:'leadership',name:'Leadership Dashboard',href:'https://principal-leadership-pilot.netlify.app/dashboard/'}
});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function sourceURL(appId,recordId,adapterId=appId) {
  const app=APP_REGISTRY[appId],variant=ADAPTER_SOURCES[adapterId];
  if(!app||!UUID.test(recordId||'')||(variant&&variant.appId!==appId))throw new Error('Choose a known saved workspace.');
  if(!variant&&adapterId!==appId)throw new Error('Choose a known app workspace.');
  if(variant&&!variant.href)throw new Error('This app edition needs its verified opening address before it can connect to Studio.');
  const url=new URL(variant?.href||app.href);
  url.searchParams.set('cw_workspace',recordId.toLowerCase());
  return url.href;
}
export const PURCHASE_ELIGIBLE_IDS = Object.freeze(CATALOG_APP_IDS.filter(id => id !== 'cultivation'));
export function purchaseURL(appId) {
  if(!PURCHASE_ELIGIBLE_IDS.includes(appId))throw new Error('This app does not have an individual saving purchase offer.');
  const url=new URL(ACCOUNT_URL);url.searchParams.set('plan','single-app');url.searchParams.set('app',appId);return url.href;
}
export function membershipURL(){const url=new URL(ACCOUNT_URL);url.searchParams.set('plan','studio');return url.href;}
export function studioReviewURL(appId,recordId) {
  if(!CATALOG_APP_IDS.includes(appId)||!UUID.test(recordId||''))throw new Error('Choose a saved app workspace.');
  const url=new URL(STUDIO_URL);url.searchParams.set('cw_source_app',appId);url.searchParams.set('cw_source_id',recordId.toLowerCase());url.hash='connections';return url.href;
}
