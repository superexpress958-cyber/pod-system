import { BadRequestException, Controller, Get, Module, NotFoundException, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { imageSize } from 'image-size';
import { Public } from '../common/current-user.js';

export const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR ?? 'uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

/** 保存一个上传的图片，返回可访问的 URL 和尺寸 */
export function saveImage(buf: Buffer, originalName: string) {
  const ext = (extname(originalName) || '.png').toLowerCase();
  if (!ALLOWED.has(ext)) throw new BadRequestException('只支持 png / jpg / webp / gif / svg 图片');
  const now = new Date();
  const sub = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  mkdirSync(join(UPLOAD_DIR, sub), { recursive: true });
  const name = `${sub}/${randomUUID()}${ext}`;
  writeFileSync(join(UPLOAD_DIR, name), buf);
  let width = 0;
  let height = 0;
  try {
    const d = imageSize(buf);
    width = d.width ?? 0;
    height = d.height ?? 0;
  } catch {
    /* svg 等可能读不到尺寸 */
  }
  return { url: `/api/files/${name}`, width, height };
}

@Controller('files')
export class FilesController {
  /** 通用图片上传（需登录），返回 { url, width, height } */
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 60 * 1024 * 1024 } }))
  upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('没有收到文件');
    return saveImage(file.buffer, file.originalname);
  }

  /** 图片访问（公开，文件名是随机 UUID） */
  @Public()
  @Get(':month/:name')
  get(@Param('month') month: string, @Param('name') name: string, @Res() res: Response) {
    if (!/^\w{1,20}$/.test(month) || !/^[\w-]+\.\w+$/.test(name)) throw new NotFoundException();
    const p = join(UPLOAD_DIR, month, name);
    if (!existsSync(p)) throw new NotFoundException();
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(p);
  }
}

@Module({ controllers: [FilesController] })
export class FilesModule {}
