import {makeAdapter,expect} from './engine.mjs';
import {cultivationDefinitions,coreDefinitions} from './catalog.mjs';
import {extendedDefinitions} from './extended.mjs';
import {personalStudioDefinition} from './personal-studio.mjs';
import {legacyWorkspaceDefinitions} from './legacy-workspaces.mjs';
export {assetRefs,walkAssetRefs,LIMITS,SCHEMA} from './engine.mjs';
const adapters=new Map([...cultivationDefinitions,...coreDefinitions,...extendedDefinitions,personalStudioDefinition,...legacyWorkspaceDefinitions].map(def=>{const adapter=makeAdapter(def);return [adapter.id,adapter];}));
export function getAdapter(adapterId){const adapter=adapters.get(adapterId);expect(adapter,'This app workspace adapter is unavailable.');return adapter;}
export function listAdapters(){return [...adapters.values()];}
export function validatePayload(appId,payload){expect(payload&&payload.appId===appId,'This workspace does not match the purchased app.');getAdapter(payload.adapterId).validate(payload);return payload;}
export function summary(payload){return getAdapter(payload?.adapterId).summary(payload);}
