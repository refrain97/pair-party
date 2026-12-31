import { get, put, BlobPreconditionFailedError, BlobServiceRateLimited } from '@vercel/blob'
import { createRoomApi } from '../backend.mjs'

import photos from '../album.mjs'

export default createRoomApi({ get, put, album: async () => ({ photos }), BlobPreconditionFailedError, BlobServiceRateLimited })
