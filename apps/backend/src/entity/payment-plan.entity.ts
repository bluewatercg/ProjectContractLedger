import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('payment_plans')
export class PaymentPlan {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  kit_id: number;

  @Column()
  contract_id: number;

  @Column({ length: 120 })
  phase_name: string;

  @Column({ type: 'date' })
  due_date: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  planned_amount: number;
}
