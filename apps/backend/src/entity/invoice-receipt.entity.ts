import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Customer } from './customer.entity';
import { Invoice } from './invoice.entity';

// 一笔流水的多个期次可能对应同一张票，视图按流水和发票汇总。
@Entity({ name: 'invoice_receipts', synchronize: false })
export class InvoiceReceipt {
  @PrimaryColumn()
  id: number;

  @PrimaryColumn()
  invoice_id: number;

  @Column()
  kit_id: number;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  @Column()
  payment_date: Date;

  @Column()
  payment_method: string;

  @Column()
  reference_number: string;

  @Column()
  notes: string;

  @Column()
  status: string;

  @Column()
  check_status: string;

  @Column()
  revision: number;

  @Column()
  payer_name: string;

  @Column()
  payer_customer_id: number;

  @ManyToOne(() => Customer, { nullable: true })
  @JoinColumn({ name: 'payer_customer_id' })
  payer_customer: Customer;

  @ManyToOne(() => Invoice, invoice => invoice.payments)
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice;
}
