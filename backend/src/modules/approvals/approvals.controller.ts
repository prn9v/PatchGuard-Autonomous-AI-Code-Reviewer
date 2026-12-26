import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiDataResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ApprovalsService } from './approvals.service';
import { ApproveDto, ReinvestigateDto, RejectDto, RequestPatchesDto } from './dto/approval-request.dto';
import { ApprovalStateDto, PatchDto, PublicationDto } from './dto/approval-response.dto';

/** Everyone who can see the repository can read. Decisions need write access on GitHub. */
@ApiTags('Approvals')
@ApiBearerAuth()
@Controller('reviews/:reviewId')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get('approval')
  @ApiOperation({ summary: 'The open approval request and all earlier ones' })
  @ApiDataResponse(ApprovalStateDto)
  state(@CurrentUser() user: AuthenticatedUser, @Param('reviewId', ParseUUIDPipe) reviewId: string): Promise<ApprovalStateDto> {
    return this.approvals.state(user, reviewId);
  }

  @Post('approval')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Approve the review for publication, or change its findings first' })
  @ApiDataResponse(ApprovalStateDto, HttpStatus.ACCEPTED)
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() body: ApproveDto,
  ): Promise<ApprovalStateDto> {
    return this.approvals.approve(user, reviewId, body);
  }

  @Post('reject')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'End the review without publishing it' })
  @ApiDataResponse(ApprovalStateDto, HttpStatus.ACCEPTED)
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() body: RejectDto,
  ): Promise<ApprovalStateDto> {
    return this.approvals.reject(user, reviewId, body);
  }

  @Post('reinvestigate')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Investigate some or all findings again, with a hint' })
  @ApiDataResponse(ApprovalStateDto, HttpStatus.ACCEPTED)
  reinvestigate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() body: ReinvestigateDto,
  ): Promise<ApprovalStateDto> {
    return this.approvals.reinvestigate(user, reviewId, body);
  }

  @Get('patches')
  @ApiOperation({ summary: 'Fixes that Gemini suggested, with the unified diff' })
  @ApiDataResponse(PatchDto)
  patches(@CurrentUser() user: AuthenticatedUser, @Param('reviewId', ParseUUIDPipe) reviewId: string): Promise<PatchDto[]> {
    return this.approvals.patches(user, reviewId);
  }

  @Post('patches')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Let Gemini write fixes. They are only suggestions.' })
  @ApiDataResponse(ApprovalStateDto, HttpStatus.ACCEPTED)
  requestPatches(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() body: RequestPatchesDto,
  ): Promise<ApprovalStateDto> {
    return this.approvals.requestPatches(user, reviewId, body);
  }

  @Post('patches/:patchId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add a fix to the review as a suggestion' })
  @ApiDataResponse(PatchDto)
  approvePatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Param('patchId', ParseUUIDPipe) patchId: string,
  ): Promise<PatchDto> {
    return this.approvals.decidePatch(user, reviewId, patchId, 'APPROVED');
  }

  @Post('patches/:patchId/reject')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(PatchDto)
  rejectPatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Param('patchId', ParseUUIDPipe) patchId: string,
  ): Promise<PatchDto> {
    return this.approvals.decidePatch(user, reviewId, patchId, 'REJECTED');
  }

  @Get('publication')
  @ApiOperation({ summary: 'What will be published on GitHub, and what was' })
  @ApiDataResponse(PublicationDto)
  publication(@CurrentUser() user: AuthenticatedUser, @Param('reviewId', ParseUUIDPipe) reviewId: string): Promise<PublicationDto> {
    return this.approvals.publication(user, reviewId);
  }
}
