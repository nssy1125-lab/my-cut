import { mycut } from './render'
;(window as unknown as { mycut: typeof mycut }).mycut = mycut
