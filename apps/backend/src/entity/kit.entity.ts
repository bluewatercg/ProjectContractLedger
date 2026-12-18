import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    OneToMany,
} from 'typeorm';

@Entity('kits')
export class Kit {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ length: 100 })
    name: string;

    @Column({ length: 50, unique: true })
    code: string;

    @Column({ type: 'text', nullable: true })
    description: string;

    @Column({
        type: 'simple-enum',
        enum: ['active', 'inactive'],
        default: 'active',
    })
    status: string;

    @Column({ type: 'boolean', default: false })
    reconciliation_requires_approval: boolean;

    @CreateDateColumn()
    created_at: Date;

    @UpdateDateColumn()
    updated_at: Date;

    @OneToMany('UserKit', 'kit')
    userKits: any[];
}
