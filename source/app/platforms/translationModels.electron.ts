/** Platform adapter `translationModels`, Desktop (spec 020-7): none — Main downloads the computer's models itself. */
import type { TranslationModelsAdapter } from './translationModels-types'

export type { ModelStatus, TranslationModelDownloadResult, TranslationModelRemoveResult, TranslationModelsAdapter } from './translationModels-types'

export const translationModels: TranslationModelsAdapter | null = null
