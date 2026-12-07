import { Module } from '@nestjs/common';
import { ErpBridgeController } from './erp-bridge.controller';
import { ErpBridgeService } from './erp-bridge.service';
import { ErpBridgeGuard } from './erp-bridge.guard';

@Module({
  controllers: [ErpBridgeController],
  providers: [ErpBridgeService, ErpBridgeGuard],
})
export class ErpBridgeModule {}
