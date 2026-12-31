import { get, put, BlobPreconditionFailedError, BlobServiceRateLimited } from '@vercel/blob'
import { createQuickApi } from '../backend.mjs'

export default createQuickApi({ get, put, BlobPreconditionFailedError, BlobServiceRateLimited })
