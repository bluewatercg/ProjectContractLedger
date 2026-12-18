import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { Invoice } from './invoice.entity';
import { Kit } from './kit.entity';
import { Customer } from './customer.entity';
import { PaymentAllocation } from './payment-allocation.entity';

@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  kit_id: number;

  @Column({ type: 'int', nullable: true })
  invoice_id: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  payer_name: string | null;

  @Column({ type: 'date', nullable: true })
  reminder_date: string | null;

  @Column({ default: 1 })
  revision: number;

  @Column({ length: 16, default: 'unchecked' })
  check_status: string;

  @OneToMany(() => PaymentAllocation, row => row.payment)
  allocations: PaymentAllocation[];

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  @Column({
    type: 'datetime',
    nullable: true,
  })
  payment_date: Date;

  @Column({
    type: 'enum',
    enum: ['cash', 'bank_transfer', 'check', 'credit_card', 'other'],
    default: 'bank_transfer',
  })
  payment_method: string;

  @Column({ length: 100, nullable: true })
  reference_number: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ nullable: true })
  payer_customer_id: number | null;

  @Column({
    type: 'enum',
    enum: ['pending', 'completed', 'failed'],
    default: 'completed',
  })
  status: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => Kit)
  @JoinColumn({ name: 'kit_id' })
  kit: Kit;

  @ManyToOne(() => Invoice, { nullable: true })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice;

  @ManyToOne(() => Customer, { nullable: true })
  @JoinColumn({ name: 'payer_customer_id' })
  payer_customer: Customer;
}

