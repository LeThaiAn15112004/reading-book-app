/** Platform adapter `translationModels`, Mobile WebView (spec 020-7): the host service through `native/bridge/translation-models.ts`. */
import { translationModelsBridge } from './native/bridge/translation-models'
import type { TranslationModelsAdapter } from './translationModels-types'

export type { ModelStatus, TranslationModelDownloadResult, TranslationModelRemoveResult, TranslationModelsAdapter } from './translationModels-types'

export const translationModels: TranslationModelsAdapter | null = translationModelsBridge
