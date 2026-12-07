/** Spec 020-7: a scriptable translation worker for the phone `translation` group tests. */
import type { TranslationWorkerPort } from '../bridge/translation'
import type { TranslationWorkerMessage, TranslationWorkerRequest } from '../translation/translation-worker-protocol'

export class FakeTranslationWorker implements TranslationWorkerPort {
  readonly posted: TranslationWorkerRequest[] = []
  terminated = false
  private handler: (message: TranslationWorkerMessage) => void = () => {}
  private errorHandler: (message: string) => void = () => {}
  post(message: TranslationWorkerRequest) {
    this.posted.push(message)
  }
  onMessage(handler: (message: TranslationWorkerMessage) => void) {
    this.handler = handler
  }
  onError(handler: (message: string) => void) {
    this.errorHandler = handler
  }
  terminate() {
    this.terminated = true
  }
  reply(message: TranslationWorkerMessage) {
    this.handler(message)
  }
  crash(message: string) {
    this.errorHandler(message)
  }
  translates() {
    return this.posted.filter((m): m is Extract<TranslationWorkerRequest, { type: 'translate' }> => m.type === 'translate')
  }
}
