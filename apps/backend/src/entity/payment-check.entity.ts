import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('payment_checks')
@Unique(['kit_id', 'payment_id', 'revision'])
export class PaymentCheck {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  kit_id: number;

  @Column()
  payment_id: number;

  @Column()
  revision: number;

  @Column({ length: 16 })
  status: 'pending' | 'approved' | 'exempt' | 'rejected';

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  @Column({ type: 'datetime', nullable: true })
  payment_date: Date;

  @Column({ length: 50 })
  payment_method: string;

  @Column({ length: 100, nullable: true })
  reference_number: string;

  @Column({ length: 200, nullable: true })
  payer_name: string;

  @Column({ nullable: true })
  payer_customer_id: number;

  @Column({ nullable: true })
  submitted_by: number;

  @Column({ type: 'datetime' })
  submitted_at: Date;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ nullable: true })
  reviewed_by: number;

  @Column({ type: 'datetime', nullable: true })
  reviewed_at: Date;

  @Column({ type: 'text', nullable: true })
  review_notes: string;

  @Column({ nullable: true })
  revoked_by: number;

  @Column({ type: 'datetime', nullable: true })
  revoked_at: Date;

  @Column({ length: 500, nullable: true })
  revoke_reason: string;

  @Column({ nullable: true })
  legacy_reconciliation_id: number;
}
