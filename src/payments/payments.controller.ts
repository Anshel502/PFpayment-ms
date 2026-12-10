import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import express from 'express';
import { PaymentSesionDto } from './dto/payment-session.dto';
import { MessagePattern, Payload } from '@nestjs/microservices';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}
  @MessagePattern('create.payment.session')
  createPaymentSession(@Payload() paymentSessionDto: PaymentSesionDto) {
    return this.paymentsService.createPaymentSession(paymentSessionDto);
  }
  @Get('success')
  success() {
    return {
      ok: true,
      message: 'Payment succesfull',
    };
  }
  @Get('cancel')
  cancel() {
    return {
      ok: true,
      message: 'Payment cancelled',
    };
  }
  @Post('webhook')
  stripeWebhook(@Res() res: express.Response, @Req() req: express.Request) {
    return this.paymentsService.stripeWebhook(req, res);
  }
}
