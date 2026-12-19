import { webdav } from './webdav.js'
import * as cheerio from 'cheerio/slim'
import CryptoJS from 'crypto-js'
import qs from 'qs'
import he from 'he'
import dayjs from 'dayjs'
import { Buffer } from 'buffer'
const modules = { webdav, get 'big-integer'() { return require('big-integer') }, dayjs, cheerio, 'crypto-js': CryptoJS, qs, he, buffer: { Buffer } }
Object.defineProperty(globalThis, '__fsMFModules', { value: modules, configurable: true })
