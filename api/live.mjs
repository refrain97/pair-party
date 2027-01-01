import { get, put, BlobPreconditionFailedError, BlobServiceRateLimited } from '@vercel/blob'
import { createLiveApi } from '../backend.mjs'
import images from '../sealed.mjs'

export default createLiveApi({get,put,BlobPreconditionFailedError,BlobServiceRateLimited},process.env,Date.now,images)
