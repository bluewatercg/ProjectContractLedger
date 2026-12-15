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
import { Customer } from './customer.entity';
import { Invoice } from './invoice.entity';
import { ContractAttachment } from './contract-attachment.entity';
import { Kit } from './kit.entity';
import { ContractInvoicePlan } from './contract-invoice-plan.entity';
import { BusinessCategory } from './business-category.entity';

@Entity('contracts')
export class Contract {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  kit_id: number;

  @Column({ length: 50, unique: true })
  contract_number: string;

  @Column()
  customer_id: number;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  project_owner: string | null;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  total_amount: number;

  @Column({ type: 'datetime', nullable: true })
  start_date: Date;

  @Column({ type: 'datetime', nullable: true })
  end_date: Date;

  @Column({
    type: 'enum',
    enum: ['draft', 'active', 'completed', 'cancelled', 'expired_non_renewed'],
    default: 'draft',
  })
  status: string;

  @Column({
    type: 'boolean',
    default: false,
    comment: '是否续签合同：true-需要续签，false-不需要续签',
  })
  is_renewable: boolean;

  @Column({
    type: 'enum',
    enum: ['5', '30', '60'],
    nullable: true,
    default: '30',
    comment: '续签提醒天数：5天、30天、60天（仅在is_renewable=true时有效）',
  })
  renewal_reminder_days: string;

  @Column({
    type: 'datetime',
    nullable: true,
    comment: '续签确认时间：用户确认续签后记录，过期但已确认的不自动完成',
  })
  renewal_confirmed_at: Date | null;

  @Column({ type: 'text', nullable: true, comment: '不续签原因' })
  non_renewal_reason: string | null;

  @Column({ type: 'int', nullable: true, comment: '不续签决策人' })
  non_renewal_decided_by: number | null;

  @Column({ type: 'datetime', nullable: true, comment: '不续签决策时间' })
  non_renewal_decided_at: Date | null;

  @Column({ type: 'int', nullable: true, comment: '关联的旧合同ID（续签新合同）' })
  previous_contract_id: number | null;

  @Column({
    type: 'enum',
    enum: ['main', 'maintenance', 'renewal', 'supplement', 'standalone'],
    default: 'standalone',
    comment: '合同类型：main-主合同，maintenance-运维合同，renewal-续签合同，supplement-补充协议，standalone-独立合同',
  })
  contract_type: string;

  @Column({ type: 'int', nullable: true, comment: '业务分类ID' })
  business_category_id: number | null;

  @Column({ type: 'text', nullable: true })
  terms: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column()
  created_by: number;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => Kit)
  @JoinColumn({ name: 'kit_id' })
  kit: Kit;

  @ManyToOne(() => Customer, customer => customer.contracts)
  @JoinColumn({ name: 'customer_id' })
  customer: Customer;

  @OneToMany(() => Invoice, invoice => invoice.contract)
  invoices: Invoice[];

  @OneToMany(() => ContractInvoicePlan, plan => plan.contract)
  invoice_plans: ContractInvoicePlan[];

  @OneToMany(() => ContractAttachment, attachment => attachment.contract)
  attachments: ContractAttachment[];

  @ManyToOne(() => Contract, { nullable: true })
  @JoinColumn({ name: 'previous_contract_id' })
  previousContract: Contract;

  @OneToMany(() => Contract, c => c.previousContract)
  successorContracts: Contract[];


  @ManyToOne(() => BusinessCategory, { nullable: true })
  @JoinColumn({ name: 'business_category_id' })
  businessCategory: BusinessCategory;
}

