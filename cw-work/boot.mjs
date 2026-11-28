import {mountWorkspaceSaving} from './client/work-ui.mjs';
mountWorkspaceSaving({adapterId:"song"}).catch(error=>console.warn('Account saving is unavailable:',error.message));
