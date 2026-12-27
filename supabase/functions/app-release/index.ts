import { z } from 'zod'

import { adminClient } from '../_shared/supabase.ts'
import { createAppReleaseHandler } from './handler.ts'

const BUCKET = 'app-releases'

Deno.serve(
  createAppReleaseHandler({
    secret: Deno.env.get('APP_RELEASE_TOKEN'),
    log: (message) => console.log(message),

    async uploadUrl(path) {
      const { data, error } = await adminClient()
        .storage.from(BUCKET)
        .createSignedUploadUrl(path, { upsert: true })
      if (error !== null) throw new Error('createSignedUploadUrl falhou')
      return data.signedUrl
    },

    async uploadedSize(path) {
      const { data, error } = await adminClient().storage.from(BUCKET).info(path)
      return error === null ? (data.size ?? null) : null
    },

    async publish(release) {
      const { data, error } = await adminClient().rpc('publish_app_release', {
        p_channel: release.channel,
        p_version_code: release.versionCode,
        p_version: release.version,
        p_notes: release.notes,
        p_size_bytes: release.sizeBytes,
        p_sha256: release.sha256,
        p_required: release.required,
      })
      if (error !== null) throw new Error('publish_app_release falhou')
      return z.array(z.number().int()).parse(data)
    },

    async removeFiles(paths) {
      const { error } = await adminClient().storage.from(BUCKET).remove(paths)
      if (error !== null) throw new Error('remove falhou')
    },
  }),
)
