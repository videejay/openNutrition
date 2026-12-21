import { analyzeMealPhoto } from '@/modules/ai/service'
import { sendTo } from '@/modules/push/service'
import { translator } from '@/i18n/all'
import { withUser } from '@/server/api'
import { config } from '@/server/config'
import { HttpError, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  limit('ai-analyze', user.id, LIMITS.aiAnalyze)
  const max = config().MAX_UPLOAD_MB * 1048576
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > max + 64 * 1024) throw new HttpError(413, 'too_large', `The photo is larger than ${config().MAX_UPLOAD_MB} MB`)
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw new HttpError(400, 'invalid_upload', 'Send the photo as multipart/form-data field "photo"')
  }
  const file = form.get('photo')
  if (!(file instanceof File)) throw new HttpError(400, 'invalid_upload', 'Missing field "photo"')
  if (file.size > max) throw new HttpError(413, 'too_large', `The photo is larger than ${config().MAX_UPLOAD_MB} MB`)
  const { analysis, done } = await analyzeMealPhoto(db, user, Buffer.from(await file.arrayBuffer()), {
    // a slow model finished after the page stopped waiting: tell the phone
    onLate: (a) => {
      if (a.status !== 'done' && a.status !== 'failed') return
      const t = translator(user.locale)
      void sendTo(db, user.id, { title: t('photo.title'), body: t(a.status === 'done' ? 'photo.push.done' : 'photo.push.failed'), tag: `photo-${a.id}`, url: `/photo?a=${a.id}` }).catch(() => {})
    },
  })
  return json({ analysis }, { status: done ? 201 : 202 })
})
