import { Controller, Get } from '@nestjs/common';
import { ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiDataResponse } from '../../common/decorators/api-responses.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ErrorResponseDto } from '../../common/dto/error-response.dto';
import { HealthResponseDto, LivenessDto } from './dto/health-response.dto';
import { HealthService } from './health.service';

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiDataResponse(HealthResponseDto)
  @ApiServiceUnavailableResponse({ type: ErrorResponseDto })
  check(): Promise<HealthResponseDto> {
    return this.health.check();
  }

  /** Whether this process still answers. It must not be restarted because a database is away. */
  @Get('live')
  @ApiDataResponse(LivenessDto)
  live(): LivenessDto {
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  }
}
