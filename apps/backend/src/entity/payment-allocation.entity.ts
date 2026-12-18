import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Payment } from './payment.entity';
import { Contract } from './contract.entity';
import { Invoice } from './invoice.entity';
import { PaymentPlan } from './payment-plan.entity';

@Entity('payment_allocations')
export class PaymentAllocation {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  kit_id: number;

  @Column()
  payment_id: number;

  @Column()
  contract_id: number;

  @Column({ type: 'int', nullable: true })
  invoice_id: number | null;

  @Column({ type: 'int', nullable: true })
  plan_id: number | null;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  @ManyToOne(() => Payment, payment => payment.allocations)
  @JoinColumn({ name: 'payment_id' })
  payment: Payment;

  @ManyToOne(() => Contract)
  @JoinColumn({ name: 'contract_id' })
  contract: Contract;

  @ManyToOne(() => Invoice, { nullable: true })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice;

  @ManyToOne(() => PaymentPlan, { nullable: true })
  @JoinColumn({ name: 'plan_id' })
  plan: PaymentPlan;
}
