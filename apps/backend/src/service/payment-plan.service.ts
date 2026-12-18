import { Provide } from '@midwayjs/core';
import { InjectDataSource } from '@midwayjs/typeorm';
import { DataSource } from 'typeorm';
import { Contract } from '../entity/contract.entity';
import { PaymentPlan } from '../entity/payment-plan.entity';
import { PaymentAllocation } from '../entity/payment-allocation.entity';
import { businessDay } from '../utils/contract-lifecycle';
import { positiveAmount, receiptDate, receiptId } from '../utils/receipt';

export type PlanInput = Pick<PaymentPlan, 'phase_name' | 'contract_id' | 'due_date' | 'planned_amount'>;

@Provide()
export class PaymentPlanService {
  @InjectDataSource()
  dataSource: DataSource;

  async list(contractId: number, kitId: number) {
    const rows = await this.dataSource.getRepository(PaymentPlan)
      .createQueryBuilder('plan')
      .leftJoin(PaymentAllocation, 'a', 'a.plan_id=plan.id AND a.kit_id=plan.kit_id AND a.contract_id=plan.contract_id')
      .leftJoin('a.payment', 'p', "p.kit_id=plan.kit_id AND p.status='completed'")
      .where('plan.kit_id=:kitId AND plan.contract_id=:contractId', {
        kitId: receiptId(kitId), contractId: receiptId(contractId),
      })
      .select('plan.id', 'id').addSelect('plan.kit_id', 'kit_id')
      .addSelect('plan.contract_id', 'contract_id').addSelect('plan.due_date', 'due_date')
      .addSelect('plan.phase_name', 'phase_name').addSelect('plan.planned_amount', 'planned_amount')
      .addSelect('COALESCE(SUM(CASE WHEN p.id IS NOT NULL THEN a.amount ELSE 0 END),0)', 'received_amount')
      .groupBy('plan.id').orderBy('plan.due_date','ASC').addOrderBy('plan.id','ASC')
      .getRawMany<Omit<PaymentPlan, 'due_date'> & { due_date: Date | string; received_amount: number }>();
    return rows.map(row => ({
      ...row,
      due_date: row.due_date instanceof Date ? businessDay(row.due_date) : row.due_date,
      planned_amount: Number(row.planned_amount),
      received_amount: Number(row.received_amount),
    }));
  }

  async save(kitId: number, dto: PlanInput, id?: number) {
    receiptId(kitId);
    const phase_name = dto.phase_name?.trim();
    if (!phase_name || phase_name.length > 120) throw new Error('请填写有效的期次名称');
    const fields = {phase_name, due_date: receiptDate(dto.due_date), planned_amount: positiveAmount(dto.planned_amount, '计划金额')};
    return this.dataSource.transaction(async manager => {
      if (id != null) {
        const plan = await manager.findOne(PaymentPlan, {
          where: { id: receiptId(id), kit_id: kitId }, lock: { mode: 'pessimistic_write' },
        });
        if (!plan || (dto.contract_id != null && dto.contract_id !== plan.contract_id)) throw new Error('收款期次不存在或合同不匹配');
        const paid=await manager.createQueryBuilder(PaymentAllocation,'a')
          .innerJoin('a.payment','p',"p.status='completed' AND p.kit_id=a.kit_id")
          .select('SUM(a.amount)','total').where('a.kit_id=:kitId AND a.plan_id=:id',{kitId,id})
          .getRawOne<{total:string}>();
        if(Number(paid?.total)>fields.planned_amount) throw new Error('收款计划金额不能低于已收金额');
        return manager.save(PaymentPlan,Object.assign(plan,fields));
      }
      const contract_id = receiptId(dto.contract_id);
      const contract = await manager.findOne(Contract, {
        where: {id: contract_id,kit_id:kitId}, lock: {mode:'pessimistic_write'},
      });
      if (!contract || contract.status==='cancelled') throw new Error('请选择本套账中的有效合同');
      return manager.save(PaymentPlan,{...fields,kit_id:kitId,contract_id});
    });
  }

  async remove(id: number,kitId: number) {
    const where = {id:receiptId(id),kit_id:receiptId(kitId)};
    return this.dataSource.transaction(async manager=>{
      const plan=await manager.findOne(PaymentPlan,{where,lock:{ mode:'pessimistic_write' }});
      if(!plan) throw new Error('收款期次不存在');
      if(await manager.countBy(PaymentAllocation,{plan_id:id,kit_id:kitId})) throw new Error('该期已有收款，请先调整分配');
      await manager.delete(PaymentPlan,where);
      return true;
    });
  }
}
