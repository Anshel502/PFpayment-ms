import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  RawBodyRequest,
} from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { Request, Response } from 'express';
import { envs, NATS_SERVICE } from 'src/config';
import Stripe from 'stripe';
import { PaymentSesionDto } from './dto/payment-session.dto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('PaymentsService');
  private readonly stripe = new Stripe(envs.stripeSecret);

  constructor(@Inject(NATS_SERVICE) private readonly client: ClientProxy) {}

  async createPaymentSession(paymentSessionDto: PaymentSesionDto) {
    const { currency, items, orderId } = paymentSessionDto;

    const lineItems = items.map((item) => ({
      price_data: {
        currency,
        product_data: {
          name: item.name,
        },
        unit_amount: Math.round(item.price * 100),
      },
      quantity: item.quantity,
    }));

    const session = await this.stripe.checkout.sessions.create({
      payment_intent_data: {
        metadata: { orderId },
      },
      line_items: lineItems,
      mode: 'payment',
      success_url: envs.stripeSuccessUrl,
      cancel_url: envs.stripeCancelUrl,
    });

    if (!session.url) {
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Could not create the payment session',
      });
    }

    return {
      success_url: session.success_url,
      cancel_url: session.cancel_url,
      url: session.url,
    };
  }

  stripeWebhook(req: RawBodyRequest<Request>, res: Response) {
    const sig = req.headers['stripe-signature'];

    if (!sig || !req.rawBody) {
      return res
        .status(400)
        .send('Webhook Error: missing signature or raw body');
    }

    let event: Stripe.Event;

    try {
      event = this.stripe.webhooks.constructEvent(
        req.rawBody,
        sig,
        envs.stripeEndpointSecret,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Webhook signature error: ${message}`);
      return res.status(400).send(`Webhook Error: ${message}`);
    }

    switch (event.type) {
      case 'charge.succeeded': {
        const chargeSucceeded = event.data.object;
        const orderId = chargeSucceeded.metadata?.orderId;

        if (!orderId) {
          this.logger.warn(
            `Charge ${chargeSucceeded.id} succeeded without orderId in metadata`,
          );
          break;
        }

        const payload = {
          stripePaymentId: chargeSucceeded.id,
          orderId,
          receiptUrl:
            chargeSucceeded.receipt_url ??
            `https://dashboard.stripe.com/test/payments/${chargeSucceeded.id}`,
        };

        this.logger.log(`Payment succeeded for order ${orderId}`);
        this.client.emit('payment.succeeded', payload);
        break;
      }
      default:
        this.logger.log(`Event ${event.type} not handled`);
    }

    return res.status(200).json({ received: true });
  }
}
