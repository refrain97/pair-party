import { get, put, BlobPreconditionFailedError, BlobServiceRateLimited } from '@vercel/blob'
import { createRoomApi } from '../backend.mjs'

export default createRoomApi({ get, put, BlobPreconditionFailedError, BlobServiceRateLimited })
