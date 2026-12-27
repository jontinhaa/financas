
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "accounts": {
                  Row: {
                    "archived_at": string | null,"card_closing_day": number | null,"card_due_day": number | null,"card_limit_cents": number | null,"created_at": string,"id": string,"kind": string,"name": string,"opening_balance_cents": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"card_closing_day"?: number | null,"card_due_day"?: number | null,"card_limit_cents"?: number | null,"created_at"?: string,"id"?: string,"kind": string,"name": string,"opening_balance_cents"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"card_closing_day"?: number | null,"card_due_day"?: number | null,"card_limit_cents"?: number | null,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"opening_balance_cents"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"alert_rules": {
                  Row: {
                    "cadence": string,"channel": string,"created_at": string,"day_of_month": number | null,"enabled": boolean,"filter": NonNullable<Json>,"id": string,"kind": string,"local_time": string,"monitor_key": string | null,"persona": string | null,"updated_at": string,"user_id": string,"weekday": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cadence": string,"channel"?: string,"created_at"?: string,"day_of_month"?: number | null,"enabled"?: boolean,"filter"?: NonNullable<Json>,"id"?: string,"kind"?: string,"local_time"?: string,"monitor_key"?: string | null,"persona"?: string | null,"updated_at"?: string,"user_id"?: string,"weekday"?: number | null
                  }
                  Update: {
                    "cadence"?: string,"channel"?: string,"created_at"?: string,"day_of_month"?: number | null,"enabled"?: boolean,"filter"?: NonNullable<Json>,"id"?: string,"kind"?: string,"local_time"?: string,"monitor_key"?: string | null,"persona"?: string | null,"updated_at"?: string,"user_id"?: string,"weekday"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"alerts": {
                  Row: {
                    "created_at": string,"dedupe_key": string,"dismissed_at": string | null,"id": string,"monitor_key": string,"payload": NonNullable<Json>,"persona": string,"read_at": string | null,"rule_id": string,"telegram_sent_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dedupe_key": string,"dismissed_at"?: string | null,"id"?: string,"monitor_key": string,"payload": NonNullable<Json>,"persona": string,"read_at"?: string | null,"rule_id": string,"telegram_sent_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"dedupe_key"?: string,"dismissed_at"?: string | null,"id"?: string,"monitor_key"?: string,"payload"?: NonNullable<Json>,"persona"?: string,"read_at"?: string | null,"rule_id"?: string,"telegram_sent_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "alerts_rule_id_user_id_fkey"
      columns: ["rule_id","user_id"]
isOneToOne: false
      referencedRelation: "alert_rules"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"bill_payments": {
                  Row: {
                    "bill_id": string,"created_at": string,"due_on": string,"status": string,"transaction_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_id": string,"created_at"?: string,"due_on": string,"status": string,"transaction_id"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "bill_id"?: string,"created_at"?: string,"due_on"?: string,"status"?: string,"transaction_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bill_payments_bill_id_user_id_fkey"
      columns: ["bill_id","user_id"]
isOneToOne: false
      referencedRelation: "bills"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bill_payments_transaction_id_user_id_fkey"
      columns: ["transaction_id","user_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"bills": {
                  Row: {
                    "account_id": string | null,"amount_cents": number,"cadence": string,"category_id": string | null,"created_at": string,"ends_on": string | null,"first_due_on": string,"id": string,"name": string,"other_series": (string)[],"series_key": string | null,"updated_at": string,"user_id": string,"varies": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"amount_cents": number,"cadence": string,"category_id"?: string | null,"created_at"?: string,"ends_on"?: string | null,"first_due_on": string,"id"?: string,"name": string,"other_series"?: (string)[],"series_key"?: string | null,"updated_at"?: string,"user_id"?: string,"varies"?: boolean
                  }
                  Update: {
                    "account_id"?: string | null,"amount_cents"?: number,"cadence"?: string,"category_id"?: string | null,"created_at"?: string,"ends_on"?: string | null,"first_due_on"?: string,"id"?: string,"name"?: string,"other_series"?: (string)[],"series_key"?: string | null,"updated_at"?: string,"user_id"?: string,"varies"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "bills_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bills_category_id_user_id_fkey"
      columns: ["category_id","user_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"budgets": {
                  Row: {
                    "category_id": string,"created_at": string,"id": string,"month": string,"planned_cents": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"created_at"?: string,"id"?: string,"month": string,"planned_cents": number,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"id"?: string,"month"?: string,"planned_cents"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budgets_category_id_user_id_fkey"
      columns: ["category_id","user_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"kind": string,"name": string,"parent_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"kind": string,"name": string,"parent_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"parent_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_parent_id_user_id_fkey"
      columns: ["parent_id","user_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"category_rules": {
                  Row: {
                    "category_id": string,"created_at": string,"hits": number,"id": string,"pattern": string,"source": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"created_at"?: string,"hits"?: number,"id"?: string,"pattern": string,"source"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"hits"?: number,"id"?: string,"pattern"?: string,"source"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "category_rules_category_id_user_id_fkey"
      columns: ["category_id","user_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"consents": {
                  Row: {
                    "created_at": string,"granted": boolean,"id": string,"kind": string,"policy_version": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"granted": boolean,"id"?: string,"kind": string,"policy_version": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"granted"?: boolean,"id"?: string,"kind"?: string,"policy_version"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"goal_allocations": {
                  Row: {
                    "amount_cents": number,"created_at": string,"goal_id": string,"id": string,"month": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"goal_id": string,"id"?: string,"month": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"goal_id"?: string,"id"?: string,"month"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "goal_allocations_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"goals": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"name": string,"target_cents": number | null,"updated_at": string,"user_id": string,"wish_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name": string,"target_cents"?: number | null,"updated_at"?: string,"user_id"?: string,"wish_id"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"target_cents"?: number | null,"updated_at"?: string,"user_id"?: string,"wish_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "goals_wish_id_user_id_fkey"
      columns: ["wish_id","user_id"]
isOneToOne: false
      referencedRelation: "purchase_plans"
      referencedColumns: ["wish_id","user_id"]
    }
                  ]
                },"imports": {
                  Row: {
                    "account_id": string,"created_at": string,"first_date": string,"format": string,"id": string,"last_date": string,"rows_inserted": number,"rows_total": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"first_date": string,"format": string,"id"?: string,"last_date": string,"rows_inserted": number,"rows_total": number,"user_id"?: string
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"first_date"?: string,"format"?: string,"id"?: string,"last_date"?: string,"rows_inserted"?: number,"rows_total"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "imports_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"mfa_recovery_codes": {
                  Row: {
                    "code_hash": string,"confirmed_at": string | null,"created_at": string,"id": string,"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"confirmed_at"?: string | null,"created_at"?: string,"id"?: string,"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "code_hash"?: string,"confirmed_at"?: string | null,"created_at"?: string,"id"?: string,"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"pix_city": string | null,"pix_key": string | null,"pix_name": string | null,"plan_income_cents": number | null,"plan_reserve_months": number | null,"plan_spending_cents": number | null,"quiet_end": number,"quiet_start": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"pix_city"?: string | null,"pix_key"?: string | null,"pix_name"?: string | null,"plan_income_cents"?: number | null,"plan_reserve_months"?: number | null,"plan_spending_cents"?: number | null,"quiet_end"?: number,"quiet_start"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"pix_city"?: string | null,"pix_key"?: string | null,"pix_name"?: string | null,"plan_income_cents"?: number | null,"plan_reserve_months"?: number | null,"plan_spending_cents"?: number | null,"quiet_end"?: number,"quiet_start"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"purchase_plan_deposits": {
                  Row: {
                    "amount_cents": number,"created_at": string,"happened_on": string,"id": string,"user_id": string,"wish_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"happened_on"?: string,"id"?: string,"user_id"?: string,"wish_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"happened_on"?: string,"id"?: string,"user_id"?: string,"wish_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_plan_deposits_wish_id_user_id_fkey"
      columns: ["wish_id","user_id"]
isOneToOne: false
      referencedRelation: "purchase_plans"
      referencedColumns: ["wish_id","user_id"]
    }
                  ]
                },"purchase_plans": {
                  Row: {
                    "chosen_monthly_cents": number | null,"created_at": string,"details": NonNullable<Json>,"kind": string,"last_notified_on": string | null,"last_snapshot": Json | null,"offers": NonNullable<Json>,"price_as_of": string,"price_source": string,"priority": number,"saved_elsewhere_cents": number,"target_is_firm": boolean,"target_month": string | null,"trade_in_cents": number,"updated_at": string,"user_id": string,"wish_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chosen_monthly_cents"?: number | null,"created_at"?: string,"details"?: NonNullable<Json>,"kind": string,"last_notified_on"?: string | null,"last_snapshot"?: Json | null,"offers"?: NonNullable<Json>,"price_as_of"?: string,"price_source"?: string,"priority"?: number,"saved_elsewhere_cents"?: number,"target_is_firm"?: boolean,"target_month"?: string | null,"trade_in_cents"?: number,"updated_at"?: string,"user_id"?: string,"wish_id": string
                  }
                  Update: {
                    "chosen_monthly_cents"?: number | null,"created_at"?: string,"details"?: NonNullable<Json>,"kind"?: string,"last_notified_on"?: string | null,"last_snapshot"?: Json | null,"offers"?: NonNullable<Json>,"price_as_of"?: string,"price_source"?: string,"priority"?: number,"saved_elsewhere_cents"?: number,"target_is_firm"?: boolean,"target_month"?: string | null,"trade_in_cents"?: number,"updated_at"?: string,"user_id"?: string,"wish_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_plans_wish_id_user_id_fkey"
      columns: ["wish_id","user_id"]
isOneToOne: true
      referencedRelation: "wishes"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"recurring_series": {
                  Row: {
                    "amount_cents": number | null,"anchor_on": string | null,"cadence": string,"created_at": string,"id": string,"series_key": string,"status": string,"transaction_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents"?: number | null,"anchor_on"?: string | null,"cadence": string,"created_at"?: string,"id"?: string,"series_key": string,"status": string,"transaction_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "amount_cents"?: number | null,"anchor_on"?: string | null,"cadence"?: string,"created_at"?: string,"id"?: string,"series_key"?: string,"status"?: string,"transaction_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_series_transaction_id_user_id_fkey"
      columns: ["transaction_id","user_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"reimbursements": {
                  Row: {
                    "amount_cents": number,"created_at": string,"debtor_name": string,"expense_transaction_id": string,"id": string,"settled_on": string | null,"settled_transaction_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"debtor_name": string,"expense_transaction_id": string,"id"?: string,"settled_on"?: string | null,"settled_transaction_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"debtor_name"?: string,"expense_transaction_id"?: string,"id"?: string,"settled_on"?: string | null,"settled_transaction_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reimbursements_expense_transaction_id_user_id_fkey"
      columns: ["expense_transaction_id","user_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "reimbursements_settled_transaction_id_user_id_fkey"
      columns: ["settled_transaction_id","user_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"security_events": {
                  Row: {
                    "created_at": string,"event": string,"id": string,"metadata": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event": string,"id"?: string,"metadata"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"tags": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"telegram_links": {
                  Row: {
                    "chat_id": number | null,"code_expires_at": string | null,"code_hash": string | null,"created_at": string,"last_account_id": string | null,"linked_at": string | null,"quiet_end": string,"quiet_start": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chat_id"?: number | null,"code_expires_at"?: string | null,"code_hash"?: string | null,"created_at"?: string,"last_account_id"?: string | null,"linked_at"?: string | null,"quiet_end"?: string,"quiet_start"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "chat_id"?: number | null,"code_expires_at"?: string | null,"code_hash"?: string | null,"created_at"?: string,"last_account_id"?: string | null,"linked_at"?: string | null,"quiet_end"?: string,"quiet_start"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "telegram_links_last_account_id_user_id_fkey"
      columns: ["last_account_id","user_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"transaction_tags": {
                  Row: {
                    "created_at": string,"tag_id": string,"transaction_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"tag_id": string,"transaction_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"tag_id"?: string,"transaction_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transaction_tags_tag_id_user_id_fkey"
      columns: ["tag_id","user_id"]
isOneToOne: false
      referencedRelation: "tags"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "transaction_tags_transaction_id_user_id_fkey"
      columns: ["transaction_id","user_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"transactions": {
                  Row: {
                    "account_id": string,"amount_cents": number,"bank_description": string | null,"category_id": string | null,"created_at": string,"description": string,"id": string,"import_hash": string | null,"import_id": string | null,"installment_count": number | null,"installment_group_id": string | null,"installment_number": number | null,"occurred_on": string,"source": string,"status": string,"transfer_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount_cents": number,"bank_description"?: string | null,"category_id"?: string | null,"created_at"?: string,"description": string,"id"?: string,"import_hash"?: string | null,"import_id"?: string | null,"installment_count"?: number | null,"installment_group_id"?: string | null,"installment_number"?: number | null,"occurred_on": string,"source"?: string,"status"?: string,"transfer_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "account_id"?: string,"amount_cents"?: number,"bank_description"?: string | null,"category_id"?: string | null,"created_at"?: string,"description"?: string,"id"?: string,"import_hash"?: string | null,"import_id"?: string | null,"installment_count"?: number | null,"installment_group_id"?: string | null,"installment_number"?: number | null,"occurred_on"?: string,"source"?: string,"status"?: string,"transfer_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transactions_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "transactions_category_id_user_id_fkey"
      columns: ["category_id","user_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "transactions_import_fkey"
      columns: ["import_id","user_id"]
isOneToOne: false
      referencedRelation: "imports"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"wishes": {
                  Row: {
                    "account_id": string | null,"amount_cents": number,"created_at": string,"decided_on": string | null,"id": string,"installment_count": number | null,"remind_on": string,"status": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"amount_cents": number,"created_at"?: string,"decided_on"?: string | null,"id"?: string,"installment_count"?: number | null,"remind_on"?: string,"status"?: string,"title": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "account_id"?: string | null,"amount_cents"?: number,"created_at"?: string,"decided_on"?: string | null,"id"?: string,"installment_count"?: number | null,"remind_on"?: string,"status"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wishes_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","user_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "ai_allowed":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"bot_ai_allowed":
{ Args: { "p_user_id": string }; Returns: string
                           },
"bot_balance_rows":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"bot_card_snapshot":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"bot_confirm_entry":
{ Args: { "p_category_id"?: string,"p_pattern"?: string,"p_transaction_id": string,"p_user_id": string }; Returns: string
                           },
"bot_context":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"bot_create_entry":
{ Args: { "p_account_id": string,"p_amount_cents": number,"p_category_id": string,"p_description": string,"p_occurred_on": string,"p_user_id": string }; Returns: string
                           },
"bot_create_wish":
{ Args: { "p_account_id": string,"p_amount_cents": number,"p_id": string,"p_installment_count": number,"p_title": string,"p_user_id": string }; Returns: Json
                           },
"bot_decide_wish":
{ Args: { "p_status": string,"p_user_id": string,"p_wish_id": string }; Returns: Json
                           },
"bot_entry":
{ Args: { "p_transaction_id": string,"p_user_id": string }; Returns: Json
                           },
"bot_review_next":
{ Args: { "p_after_id"?: string,"p_user_id": string }; Returns: Json
                           },
"bot_transcription_allowed":
{ Args: { "p_charge"?: boolean,"p_seconds": number,"p_user_id": string }; Returns: string
                           },
"bot_undo_entry":
{ Args: { "p_transaction_id": string,"p_user_id": string }; Returns: string
                           },
"bot_undo_wish":
{ Args: { "p_user_id": string,"p_wish_id": string }; Returns: string
                           },
"bot_wish":
{ Args: { "p_user_id": string,"p_wish_id": string }; Returns: Json
                           },
"bot_wishes":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"claim_telegram_alerts":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"confirm_recovery_codes":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"confirm_review":
{ Args: { "p_items": Json }; Returns: number
                           },
"consume_recovery_code":
{ Args: { "p_code": string,"p_user_id": string }; Returns: string
                           },
"create_installment_purchase":
{ Args: { "p_account_id": string,"p_category_id"?: string,"p_description": string,"p_parcels": Json }; Returns: string
                           },
"create_telegram_link_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"create_transfer":
{ Args: { "p_amount_cents": number,"p_description": string,"p_from_account_id": string,"p_occurred_on": string,"p_to_account_id": string }; Returns: string
                           },
"discard_recovery_codes":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"export_my_data":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"import_transactions":
{ Args: { "p_account_id": string,"p_format": string,"p_rows": Json }; Returns: {
              "existing_count": number,"inserted_count": number,"new_import_id": string
            }[]
                           },
"keepalive":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"learn_category_rules":
{ Args: { "p_rules": Json }; Returns: undefined
                           },
"mark_card_payment":
{ Args: { "p_from_account_id": string,"p_imported_id": string }; Returns: string
                           },
"mcp_authorization_client":
{ Args: { "p_authorization_id": string }; Returns: {
              "client_id": string,"has_grant": boolean
            }[]
                           },
"mcp_call_gate":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mcp_confirm_delete":
{ Args: { "p_id": string,"p_token": string }; Returns: boolean
                           },
"mcp_grant":
{ Args: { "p_client_id": string }; Returns: undefined
                           },
"mcp_grants_list":
{ Args: Record<PropertyKey, never>; Returns: {
              "approved_at": string,"client_id": string
            }[]
                           },
"mcp_preview_delete":
{ Args: { "p_id": string }; Returns: string
                           },
"mcp_revoke":
{ Args: { "p_client_id": string }; Returns: boolean
                           },
"mcp_take_connect_notice":
{ Args: { "p_client_id": string }; Returns: number
                           },
"merge_manual_duplicate":
{ Args: { "p_category_id"?: string,"p_imported_id": string,"p_manual_id": string }; Returns: boolean
                           },
"monitor_snapshot":
{ Args: { "p_from": string,"p_until": string,"p_user_id": string }; Returns: Json
                           },
"monitor_users":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"newer_app_releases":
{ Args: { "p_after": number,"p_channel": string }; Returns: {
              "notes": (string)[],"required": boolean,"sha256": string,"size_bytes": number,"version": string,"version_code": number
            }[]
                           },
"publish_app_release":
{ Args: { "p_channel": string,"p_notes": (string)[],"p_required": boolean,"p_sha256": string,"p_size_bytes": number,"p_version": string,"p_version_code": number }; Returns: (number)[]
                           },
"receive_reimbursement_part":
{ Args: { "p_expected_cents": number,"p_id": string,"p_on"?: string,"p_received_cents": number,"p_transaction_id"?: string }; Returns: undefined
                           },
"recovery_codes_remaining":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"regenerate_recovery_codes":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"release_recovery_code":
{ Args: { "p_code_id": string,"p_user_id": string }; Returns: undefined
                           },
"release_telegram_alerts":
{ Args: { "p_ids": (string)[],"p_user_id": string }; Returns: number
                           },
"save_alerts":
{ Args: { "p_alerts": Json,"p_user_id": string }; Returns: number
                           },
"set_budget":
{ Args: { "p_category_id": string,"p_month": string,"p_planned_cents": number }; Returns: undefined
                           },
"set_budgets":
{ Args: { "p_items": Json,"p_month": string }; Returns: number
                           },
"set_month_focus":
{ Args: { "p_category_id": string,"p_max_count": number,"p_month": string }; Returns: string
                           },
"set_month_goal":
{ Args: { "p_amount_cents": number,"p_goal_id": string,"p_month": string }; Returns: string
                           },
"set_transaction_tags":
{ Args: { "p_tag_ids": (string)[],"p_transaction_id": string }; Returns: undefined
                           },
"telegram_claim_update":
{ Args: { "p_update_id": number }; Returns: boolean
                           },
"telegram_delivery_targets":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"telegram_link_chat":
{ Args: { "p_chat_id": number,"p_token": string }; Returns: string
                           },
"telegram_unlink_chat":
{ Args: { "p_chat_id": number }; Returns: boolean
                           },
"telegram_user_for_chat":
{ Args: { "p_chat_id": number }; Returns: string
                           },
"unlink_my_telegram":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
