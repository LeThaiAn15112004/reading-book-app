package expo.modules.readmate.audioplayer

import android.content.Context

/**
 * What Read Aloud shows to the system (spec 020-6 research R7 / R8): the media session (notification, lock screen,
 * headset buttons), audio focus and "becoming noisy". Increment A (foreground reading) needs none of it: focus is always
 * granted and nothing is published. Increment C (tasks T028 – T030) fills this in.
 */
internal object ReadAloudSessionGlue {
  fun open(ctx: Context, session: ReadAloudController.Session) {}

  fun close() {}

  /** True when reading may start now. */
  fun requestFocus(): Boolean = true

  fun abandonFocus() {}
}
