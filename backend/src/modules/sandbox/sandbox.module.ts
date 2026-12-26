import { Module } from '@nestjs/common';
import { SandboxClient } from './sandbox.client';

@Module({
  providers: [SandboxClient],
  exports: [SandboxClient],
})
export class SandboxModule {}
