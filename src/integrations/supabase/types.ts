export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_notice_reads: {
        Row: {
          notice_id: string
          read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          notice_id: string
          read_at?: string | null
          user_id: string
        }
        Update: {
          notice_id?: string
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_notice_reads_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "admin_notices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_notice_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_notices: {
        Row: {
          body: string
          cancela_em: string
          channels: string[]
          created_at: string
          created_by: string
          href: string | null
          id: string
          private_notice: boolean
          push_enviados: number
          scope: string
          target_user: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          cancela_em?: string
          channels: string[]
          created_at?: string
          created_by: string
          href?: string | null
          id?: string
          private_notice?: boolean
          push_enviados?: number
          scope: string
          target_user?: string | null
          title: string
        }
        Update: {
          body?: string
          cancela_em?: string
          channels?: string[]
          created_at?: string
          created_by?: string
          href?: string | null
          id?: string
          private_notice?: boolean
          push_enviados?: number
          scope?: string
          target_user?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_notices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_notices_target_user_fkey"
            columns: ["target_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_acks: {
        Row: {
          acknowledged_at: string
          acknowledged_by: string
          alert_key: string
          signature: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          acknowledged_by: string
          alert_key: string
          signature: NonNullable<Json>
        }
        Update: {
          acknowledged_at?: string
          acknowledged_by?: string
          alert_key?: string
          signature?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "alert_acks_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          actor_label: string | null
          action: string
          actor_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: number
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          target_user_id?: string | null
        }
        Relationships: []
      }
      cancellation_attempts: {
        Row: {
          attempt_number: number
          calendar_revision: number
          chip_id: string
          created_at: string
          created_by: string
          deadline: string
          id: string
          notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          result: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_number: number
          calendar_revision: number
          chip_id: string
          created_at?: string
          created_by: string
          deadline: string
          id?: string
          notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          result?: string
          sent_at: string
        }
        Update: {
          attempt_number?: number
          calendar_revision?: number
          chip_id?: string
          created_at?: string
          created_by?: string
          deadline?: string
          id?: string
          notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          result?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cancellation_attempts_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
        ]
      }
      cancellation_batches: {
        Row: {
          asked_at: string
          asked_by: string | null
          carrier_id: string | null
          email_error: string | null
          email_status: string
          email_to: string | null
          id: string
          note: string | null
          supplier_id: string
          total_lines: number
        }
        ComputedFields: never
        Insert: {
          asked_at?: string
          asked_by?: string | null
          carrier_id?: string | null
          email_error?: string | null
          email_status?: string
          email_to?: string | null
          id?: string
          note?: string | null
          supplier_id: string
          total_lines?: number
        }
        Update: {
          asked_at?: string
          asked_by?: string | null
          carrier_id?: string | null
          email_error?: string | null
          email_status?: string
          email_to?: string | null
          id?: string
          note?: string | null
          supplier_id?: string
          total_lines?: number
        }
        Relationships: [
          {
            foreignKeyName: "cancellation_batches_asked_by_fkey"
            columns: ["asked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cancellation_batches_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "carriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cancellation_batches_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      carriers: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "carriers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chip_history: {
        Row: {
          action: string
          actor_id: string
          actor_name: string
          after_data: NonNullable<Json>
          before_data: Json | null
          chip_id: string
          created_at: string
          id: number
          new_status: Database["public"]["Enums"]["chip_status"]
          previous_status: Database["public"]["Enums"]["chip_status"] | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          actor_name: string
          after_data: NonNullable<Json>
          before_data?: Json | null
          chip_id: string
          created_at?: string
          id?: never
          new_status: Database["public"]["Enums"]["chip_status"]
          previous_status?: Database["public"]["Enums"]["chip_status"] | null
        }
        Update: {
          action?: string
          actor_id?: string
          actor_name?: string
          after_data?: NonNullable<Json>
          before_data?: Json | null
          chip_id?: string
          created_at?: string
          id?: never
          new_status?: Database["public"]["Enums"]["chip_status"]
          previous_status?: Database["public"]["Enums"]["chip_status"] | null
        }
        Relationships: [
          {
            foreignKeyName: "chip_history_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
        ]
      }
      chip_import_rows: {
        Row: {
          batch_number: number | null
          chip_id: string | null
          created_at: string
          id: string
          import_id: string
          normalized_data: Json | null
          processed_at: string | null
          processing_error: string | null
          raw_data: NonNullable<Json>
          record_number: number
          row_number: number
          status: string
          updated_at: string
          validation_errors: NonNullable<Json>
          validation_status: string
          validation_warnings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          batch_number?: never
          chip_id?: string | null
          created_at?: string
          id?: string
          import_id: string
          normalized_data?: Json | null
          processed_at?: string | null
          processing_error?: string | null
          raw_data: NonNullable<Json>
          record_number: number
          row_number: number
          status?: string
          updated_at?: string
          validation_errors?: NonNullable<Json>
          validation_status?: string
          validation_warnings?: NonNullable<Json>
        }
        Update: {
          batch_number?: never
          chip_id?: string | null
          created_at?: string
          id?: string
          import_id?: string
          normalized_data?: Json | null
          processed_at?: string | null
          processing_error?: string | null
          raw_data?: NonNullable<Json>
          record_number?: number
          row_number?: number
          status?: string
          updated_at?: string
          validation_errors?: NonNullable<Json>
          validation_status?: string
          validation_warnings?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "chip_import_rows_chip_origin_fk"
            columns: ["chip_id", "import_id", "row_number"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id", "import_id", "import_row_number"]
          },
          {
            foreignKeyName: "chip_import_rows_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "chip_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      chip_imports: {
        Row: {
          actor_id: string
          allow_duplicate_lines: boolean
          column_mapping: NonNullable<Json>
          confirmed_at: string | null
          created_at: string
          duplicate_rows: number
          error_message: string | null
          error_rows: number
          file_format: string
          file_hash: string
          file_name: string
          finished_at: string | null
          id: string
          invalid_rows: number
          processed_rows: number
          started_at: string | null
          status: string
          success_rows: number
          total_rows: number
          updated_at: string
          valid_rows: number
          validated_at: string | null
          validated_rows: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          allow_duplicate_lines?: boolean
          column_mapping?: NonNullable<Json>
          confirmed_at?: string | null
          created_at?: string
          duplicate_rows?: number
          error_message?: string | null
          error_rows?: number
          file_format: string
          file_hash: string
          file_name: string
          finished_at?: string | null
          id?: string
          invalid_rows?: number
          processed_rows?: number
          started_at?: string | null
          status?: string
          success_rows?: number
          total_rows: number
          updated_at?: string
          valid_rows?: number
          validated_at?: string | null
          validated_rows?: number
        }
        Update: {
          actor_id?: string
          allow_duplicate_lines?: boolean
          column_mapping?: NonNullable<Json>
          confirmed_at?: string | null
          created_at?: string
          duplicate_rows?: number
          error_message?: string | null
          error_rows?: number
          file_format?: string
          file_hash?: string
          file_name?: string
          finished_at?: string | null
          id?: string
          invalid_rows?: number
          processed_rows?: number
          started_at?: string | null
          status?: string
          success_rows?: number
          total_rows?: number
          updated_at?: string
          valid_rows?: number
          validated_at?: string | null
          validated_rows?: number
        }
        Relationships: []
      }
      chip_price_changes: {
        Row: {
          actor_id: string
          campo: string
          chip_id: string
          created_at: string
          de_cents: number | null
          id: number
          modo: string
          motivo: string | null
          para_cents: number
          percentual: number | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          campo: string
          chip_id: string
          created_at?: string
          de_cents?: number | null
          id?: number
          modo: string
          motivo?: string | null
          para_cents: number
          percentual?: number | null
        }
        Update: {
          actor_id?: string
          campo?: string
          chip_id?: string
          created_at?: string
          de_cents?: number | null
          id?: number
          modo?: string
          motivo?: string | null
          para_cents?: number
          percentual?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "chip_price_changes_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
        ]
      }
      chips: {
        Row: {
          operational_review: string | null
          tracker_model: string | null
          installation_date: string | null
          installation_technician: string | null
          plan_customer: string | null
          tracker_mode: string | null
          plan_months: number | null
          plan_start: string | null
          plan_due: string | null
          plan_cents: number | null
          activation_date: string | null
          activation_deadline: string | null
          activation_deadline_override: string | null
          apn: string | null
          cancellation_batch_id: string | null
          cancellation_effective_at: string | null
          cancellation_fee_cents: number
          cancellation_sent_at: string | null
          carrier_id: string
          client_id: string | null
          cost_cents: number | null
          created_at: string
          created_by: string
          disposal_reason: string | null
          disposed_at: string | null
          disposed_by: string | null
          exit_kind: string | null
          iccid: string
          id: string
          imei: string | null
          import_id: string | null
          import_row_number: number | null
          last_connection_at: string | null
          msisdn: string | null
          negotiated_value: number | null
          notes: string | null
          plan_name: string | null
          purchase_date: string | null
          reactivation_date: string | null
          reactivation_fee_cents: number
          reactivation_requested_at: string | null
          record_source: string
          replaced_by_chip: string | null
          reseller_id: string | null
          revision: number
          sale_cents: number | null
          status: Database["public"]["Enums"]["chip_status"]
          supplier_id: string
          updated_at: string
          updated_by: string
          vehicle_model: string | null
          vehicle_plate: string | null
        }
        ComputedFields: never
        Insert: {
          tracker_model?: string | null
          installation_date?: string | null
          installation_technician?: string | null
          plan_customer?: string | null
          tracker_mode?: string | null
          plan_months?: number | null
          plan_start?: string | null
          plan_due?: string | null
          plan_cents?: number | null
          activation_date?: string | null
          activation_deadline?: string | null
          activation_deadline_override?: string | null
          apn?: string | null
          cancellation_batch_id?: string | null
          cancellation_effective_at?: string | null
          cancellation_fee_cents?: number
          cancellation_sent_at?: string | null
          carrier_id: string
          client_id?: string | null
          cost_cents?: number | null
          created_at?: string
          created_by: string
          disposal_reason?: string | null
          disposed_at?: string | null
          disposed_by?: string | null
          exit_kind?: string | null
          iccid: string
          id?: string
          imei?: string | null
          import_id?: string | null
          import_row_number?: number | null
          last_connection_at?: string | null
          msisdn?: string | null
          negotiated_value?: number | null
          notes?: string | null
          plan_name?: string | null
          purchase_date?: string | null
          reactivation_date?: string | null
          reactivation_fee_cents?: number
          reactivation_requested_at?: string | null
          record_source?: string
          replaced_by_chip?: string | null
          reseller_id?: string | null
          revision?: number
          sale_cents?: number | null
          status?: Database["public"]["Enums"]["chip_status"]
          supplier_id: string
          updated_at?: string
          updated_by: string
          vehicle_model?: string | null
          vehicle_plate?: string | null
        }
        Update: {
          tracker_model?: string | null
          installation_date?: string | null
          installation_technician?: string | null
          plan_customer?: string | null
          tracker_mode?: string | null
          plan_months?: number | null
          plan_start?: string | null
          plan_due?: string | null
          plan_cents?: number | null
          activation_date?: string | null
          activation_deadline?: string | null
          activation_deadline_override?: string | null
          apn?: string | null
          cancellation_batch_id?: string | null
          cancellation_effective_at?: string | null
          cancellation_fee_cents?: number
          cancellation_sent_at?: string | null
          carrier_id?: string
          client_id?: string | null
          cost_cents?: number | null
          created_at?: string
          created_by?: string
          disposal_reason?: string | null
          disposed_at?: string | null
          disposed_by?: string | null
          exit_kind?: string | null
          iccid?: string
          id?: string
          imei?: string | null
          import_id?: string | null
          import_row_number?: number | null
          last_connection_at?: string | null
          msisdn?: string | null
          negotiated_value?: number | null
          notes?: string | null
          plan_name?: string | null
          purchase_date?: string | null
          reactivation_date?: string | null
          reactivation_fee_cents?: number
          reactivation_requested_at?: string | null
          record_source?: string
          replaced_by_chip?: string | null
          reseller_id?: string | null
          revision?: number
          sale_cents?: number | null
          status?: Database["public"]["Enums"]["chip_status"]
          supplier_id?: string
          updated_at?: string
          updated_by?: string
          vehicle_model?: string | null
          vehicle_plate?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chips_cancellation_batch_id_fkey"
            columns: ["cancellation_batch_id"]
            isOneToOne: false
            referencedRelation: "cancellation_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "carriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_customer_fk"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_disposed_by_fkey"
            columns: ["disposed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_import_row_fk"
            columns: ["import_id", "import_row_number"]
            isOneToOne: true
            referencedRelation: "chip_import_rows"
            referencedColumns: ["import_id", "row_number"]
          },
          {
            foreignKeyName: "chips_replaced_by_chip_fkey"
            columns: ["replaced_by_chip"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chips_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      chips_cost_backup_20261209: {
        Row: {
          cost_cents: number | null
          iccid: string | null
          id: string | null
          salvo_em: string | null
          supplier_id: string | null
        }
        ComputedFields: never
        Insert: {
          cost_cents?: number | null
          iccid?: string | null
          id?: string | null
          salvo_em?: string | null
          supplier_id?: string | null
        }
        Update: {
          cost_cents?: number | null
          iccid?: string | null
          id?: string | null
          salvo_em?: string | null
          supplier_id?: string | null
        }
        Relationships: []
      }
      conference_history: {
        Row: {
          actor_id: string
          actor_name: string
          after_data: NonNullable<Json>
          before_data: NonNullable<Json>
          calendar_revision: number
          chip_id: string
          chip_revision: number
          created_at: string
          deadline: string
          id: number
          new_status: Database["public"]["Enums"]["chip_status"]
          notes: string | null
          previous_status: Database["public"]["Enums"]["chip_status"]
          result: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          actor_name: string
          after_data: NonNullable<Json>
          before_data: NonNullable<Json>
          calendar_revision: number
          chip_id: string
          chip_revision: number
          created_at?: string
          deadline: string
          id?: never
          new_status: Database["public"]["Enums"]["chip_status"]
          notes?: string | null
          previous_status: Database["public"]["Enums"]["chip_status"]
          result: string
        }
        Update: {
          actor_id?: string
          actor_name?: string
          after_data?: NonNullable<Json>
          before_data?: NonNullable<Json>
          calendar_revision?: number
          chip_id?: string
          chip_revision?: number
          created_at?: string
          deadline?: string
          id?: never
          new_status?: Database["public"]["Enums"]["chip_status"]
          notes?: string | null
          previous_status?: Database["public"]["Enums"]["chip_status"]
          result?: string
        }
        Relationships: [
          {
            foreignKeyName: "conference_history_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_history: {
        Row: {
          action: string
          actor_id: string
          actor_name: string
          after_data: Json | null
          before_data: Json | null
          chip_id: string | null
          created_at: string
          customer_id: string
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          actor_name: string
          after_data?: Json | null
          before_data?: Json | null
          chip_id?: string | null
          created_at?: string
          customer_id: string
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string
          actor_name?: string
          after_data?: Json | null
          before_data?: Json | null
          chip_id?: string | null
          created_at?: string
          customer_id?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "customer_history_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_history_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          cpf_responsavel: string | null
          whatsapp: string | null
          pais: string | null
          ponto_referencia: string | null
          tipo_pessoa: string | null
          nome_fantasia: string | null
          rg_ie: string | null
          data_nascimento_fundacao: string | null
          observacoes: string | null
          cep: string | null
          logradouro: string | null
          numero: string | null
          complemento: string | null
          bairro: string | null
          cidade: string | null
          uf: string | null
          telefone_secundario: string | null
          responsavel: string | null
          email_financeiro: string | null
          codigo_externo: string | null
          active: boolean
          created_at: string
          created_by: string
          document: string
          email: string
          id: string
          name: string
          phone: string
          revision: number
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          cpf_responsavel?: string | null
          whatsapp?: string | null
          pais?: string | null
          ponto_referencia?: string | null
          tipo_pessoa?: string | null
          nome_fantasia?: string | null
          rg_ie?: string | null
          data_nascimento_fundacao?: string | null
          observacoes?: string | null
          cep?: string | null
          logradouro?: string | null
          numero?: string | null
          complemento?: string | null
          bairro?: string | null
          cidade?: string | null
          uf?: string | null
          telefone_secundario?: string | null
          responsavel?: string | null
          email_financeiro?: string | null
          codigo_externo?: string | null
          active?: boolean
          created_at?: string
          created_by: string
          document: string
          email: string
          id?: string
          name: string
          phone: string
          revision?: number
          updated_at?: string
          updated_by: string
        }
        Update: {
          cpf_responsavel?: string | null
          whatsapp?: string | null
          pais?: string | null
          ponto_referencia?: string | null
          tipo_pessoa?: string | null
          nome_fantasia?: string | null
          rg_ie?: string | null
          data_nascimento_fundacao?: string | null
          observacoes?: string | null
          cep?: string | null
          logradouro?: string | null
          numero?: string | null
          complemento?: string | null
          bairro?: string | null
          cidade?: string | null
          uf?: string | null
          telefone_secundario?: string | null
          responsavel?: string | null
          email_financeiro?: string | null
          codigo_externo?: string | null
          active?: boolean
          created_at?: string
          created_by?: string
          document?: string
          email?: string
          id?: string
          name?: string
          phone?: string
          revision?: number
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      daily_tasks: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          assigned_to: string | null
          chip_id: string | null
          claimed_at: string | null
          claimed_by: string | null
          created_at: string
          created_by: string | null
          detail: string | null
          done_at: string | null
          done_by: string | null
          done_note: string | null
          due_date: string
          id: string
          kind: Database["public"]["Enums"]["task_kind"]
          next_reminder_at: string | null
          personal: boolean
          remind_time: string | null
          reminder_interval_minutes: number
          reminder_last_sent_at: string | null
          reminder_limit: number
          reminders_sent: number
          repeat_day: number | null
          repeat_kind: string | null
          repeat_weekday: number | null
          routine_key: string | null
          source_key: string | null
          status: Database["public"]["Enums"]["task_status"]
          title: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          assigned_to?: string | null
          chip_id?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          created_by?: string | null
          detail?: string | null
          done_at?: string | null
          done_by?: string | null
          done_note?: string | null
          due_date?: string
          id?: string
          kind?: Database["public"]["Enums"]["task_kind"]
          next_reminder_at?: string | null
          personal?: boolean
          remind_time?: string | null
          reminder_interval_minutes?: number
          reminder_last_sent_at?: string | null
          reminder_limit?: number
          reminders_sent?: number
          repeat_day?: number | null
          repeat_kind?: string | null
          repeat_weekday?: number | null
          routine_key?: string | null
          source_key?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          assigned_to?: string | null
          chip_id?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          created_by?: string | null
          detail?: string | null
          done_at?: string | null
          done_by?: string | null
          done_note?: string | null
          due_date?: string
          id?: string
          kind?: Database["public"]["Enums"]["task_kind"]
          next_reminder_at?: string | null
          personal?: boolean
          remind_time?: string | null
          reminder_interval_minutes?: number
          reminder_last_sent_at?: string | null
          reminder_limit?: number
          reminders_sent?: number
          repeat_day?: number | null
          repeat_kind?: string | null
          repeat_weekday?: number | null
          routine_key?: string | null
          source_key?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_tasks_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tasks_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "chips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tasks_claimed_by_fkey"
            columns: ["claimed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tasks_done_by_fkey"
            columns: ["done_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      disposal_reasons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          custom: boolean
          label: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          custom?: boolean
          label: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          custom?: boolean
          label?: string
        }
        Relationships: [
          {
            foreignKeyName: "disposal_reasons_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      edit_locks: {
        Row: {
          holder_id: string
          holder_name: string
          renewed_at: string
          resource_id: string
          resource_kind: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          holder_id: string
          holder_name: string
          renewed_at?: string
          resource_id: string
          resource_kind: string
          started_at?: string
        }
        Update: {
          holder_id?: string
          holder_name?: string
          renewed_at?: string
          resource_id?: string
          resource_kind?: string
          started_at?: string
        }
        Relationships: []
      }
      holiday_calendar: {
        Row: {
          id: number
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id: number
          revision?: number
          updated_at?: string
        }
        Update: {
          id?: number
          revision?: number
          updated_at?: string
        }
        Relationships: []
      }
      import_batches: {
        Row: {
          actor_id: string
          batch_number: number | null
          created_at: string
          file_name: string
          id: string
          import_id: string | null
          request_hash: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          batch_number?: number | null
          created_at?: string
          file_name: string
          id: string
          import_id?: string | null
          request_hash?: string
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          batch_number?: number | null
          created_at?: string
          file_name?: string
          id?: string
          import_id?: string | null
          request_hash?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "import_batches_parent_actor_fk"
            columns: ["import_id", "actor_id"]
            isOneToOne: false
            referencedRelation: "chip_imports"
            referencedColumns: ["id", "actor_id"]
          },
        ]
      }
      invites: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          note: string | null
          role: string
          token: string
          used_at: string | null
          used_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          note?: string | null
          role?: string
          token: string
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          note?: string | null
          role?: string
          token?: string
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      login_attempts: {
        Row: {
          created_at: string
          id: number
          key_hash: string
          success: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          key_hash: string
          success: boolean
        }
        Update: {
          created_at?: string
          id?: never
          key_hash?: string
          success?: boolean
        }
        Relationships: []
      }
      national_holidays: {
        Row: {
          active: boolean
          created_at: string
          day: string
          name: string
          revision: number
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          day: string
          name: string
          revision?: number
          updated_at?: string
          updated_by: string
        }
        Update: {
          active?: boolean
          created_at?: string
          day?: string
          name?: string
          revision?: number
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      notification_dispatch: {
        Row: {
          created_at: string
          id: number
          outbox_id: number
          request_id: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          outbox_id: number
          request_id?: number | null
        }
        Update: {
          created_at?: string
          id?: number
          outbox_id?: number
          request_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_dispatch_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: false
            referencedRelation: "notification_outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_outbox: {
        Row: {
          body: string | null
          channel: string
          created_at: string
          data: NonNullable<Json>
          error: string | null
          id: number
          sent_at: string | null
          status: string
          title: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          channel: string
          created_at?: string
          data?: NonNullable<Json>
          error?: string | null
          id?: number
          sent_at?: string | null
          status?: string
          title: string
          user_id?: string | null
        }
        Update: {
          body?: string | null
          channel?: string
          created_at?: string
          data?: NonNullable<Json>
          error?: string | null
          id?: number
          sent_at?: string | null
          status?: string
          title?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      price_table: {
        Row: {
          band_cents: number[]
          band_through: number[]
          base_cents: number
          base_vehicles: number
          cancellation_fee_cents: number
          chip_cost_cents: number
          chip_unit_cents: number
          id: number
          minimum_cents: number
          notes: string | null
          reactivation_fee_cents: number
          revision: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          band_cents?: number[]
          band_through?: number[]
          base_cents?: number
          base_vehicles?: number
          cancellation_fee_cents?: number
          chip_cost_cents?: number
          chip_unit_cents?: number
          id?: number
          minimum_cents?: number
          notes?: string | null
          reactivation_fee_cents?: number
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          band_cents?: number[]
          band_through?: number[]
          base_cents?: number
          base_vehicles?: number
          cancellation_fee_cents?: number
          chip_cost_cents?: number
          chip_unit_cents?: number
          id?: number
          minimum_cents?: number
          notes?: string | null
          reactivation_fee_cents?: number
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "price_table_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          cpf: string | null
          created_at: string
          created_by: string | null
          email: string
          full_name: string
          id: string
          updated_at: string
          username: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cpf?: string | null
          created_at?: string
          created_by?: string | null
          email: string
          full_name: string
          id: string
          updated_at?: string
          username: string
        }
        Update: {
          active?: boolean
          cpf?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          full_name?: string
          id?: string
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      push_devices: {
        Row: {
          active: boolean
          created_at: string
          id: string
          last_seen: string
          platform: string
          token: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          last_seen?: string
          platform: string
          token: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          last_seen?: string
          platform?: string
          token?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      realtime_pings: {
        Row: {
          body: string | null
          created_at: string
          href: string | null
          id: number
          kind: string
          target_user: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: never
          kind: string
          target_user?: string | null
          title?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: never
          kind?: string
          target_user?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "realtime_pings_target_user_fkey"
            columns: ["target_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_charges: {
        Row: {
          active: boolean
          created_at: string
          id: string
          key: string
          kind: string
          label: string
          quantity: number
          reseller_id: string
          unit_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          key: string
          kind: string
          label: string
          quantity?: number
          reseller_id: string
          unit_cents?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          key?: string
          kind?: string
          label?: string
          quantity?: number
          reseller_id?: string
          unit_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_charges_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_installment_plans: {
        Row: {
          cadence: string
          created_at: string
          created_by: string | null
          description: string
          first_due_date: string
          id: string
          installments_count: number
          kind: string
          notes: string | null
          reseller_id: string
          total_cents: number
        }
        ComputedFields: never
        Insert: {
          cadence: string
          created_at?: string
          created_by?: string | null
          description: string
          first_due_date: string
          id?: string
          installments_count: number
          kind: string
          notes?: string | null
          reseller_id: string
          total_cents: number
        }
        Update: {
          cadence?: string
          created_at?: string
          created_by?: string | null
          description?: string
          first_due_date?: string
          id?: string
          installments_count?: number
          kind?: string
          notes?: string | null
          reseller_id?: string
          total_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "reseller_installment_plans_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_installments: {
        Row: {
          amount_cents: number
          due_date: string
          id: string
          installment_no: number
          paid_at: string | null
          paid_cents: number
          plan_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          due_date: string
          id?: string
          installment_no: number
          paid_at?: string | null
          paid_cents?: number
          plan_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          due_date?: string
          id?: string
          installment_no?: number
          paid_at?: string | null
          paid_cents?: number
          plan_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_installments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "reseller_installment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_invoices: {
        Row: {
          breakdown: Json | null
          cancellation_cents: number
          cancellations: number
          chip_count: number
          chips_cents: number
          closed_at: string | null
          closed_by: string | null
          competence: string
          created_at: string
          created_by: string
          due_date: string
          id: string
          minimum_applied: boolean
          notes: string | null
          paid_at: string | null
          paid_cents: number | null
          reseller_id: string
          service_order: Json | null
          services_cents: number
          status: string
          substitutions: number
          total_cents: number
          updated_at: string
          vehicles: number
          vehicles_cents: number
        }
        ComputedFields: never
        Insert: {
          breakdown?: Json | null
          cancellation_cents?: number
          cancellations?: number
          chip_count: number
          chips_cents: number
          closed_at?: string | null
          closed_by?: string | null
          competence: string
          created_at?: string
          created_by: string
          due_date: string
          id?: string
          minimum_applied?: boolean
          notes?: string | null
          paid_at?: string | null
          paid_cents?: number | null
          reseller_id: string
          service_order?: Json | null
          services_cents: number
          status?: string
          substitutions?: number
          total_cents: number
          updated_at?: string
          vehicles: number
          vehicles_cents: number
        }
        Update: {
          breakdown?: Json | null
          cancellation_cents?: number
          cancellations?: number
          chip_count?: number
          chips_cents?: number
          closed_at?: string | null
          closed_by?: string | null
          competence?: string
          created_at?: string
          created_by?: string
          due_date?: string
          id?: string
          minimum_applied?: boolean
          notes?: string | null
          paid_at?: string | null
          paid_cents?: number | null
          reseller_id?: string
          service_order?: Json | null
          services_cents?: number
          status?: string
          substitutions?: number
          total_cents?: number
          updated_at?: string
          vehicles?: number
          vehicles_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "reseller_invoices_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_invoices_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_manual_charges: {
        Row: {
          competence: string
          created_at: string
          created_by: string
          description: string
          due_date: string
          id: string
          notes: string | null
          number: number
          paid_at: string | null
          paid_by: string | null
          paid_cents: number
          reference: string | null
          reseller_id: string
          status: string
          total_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          competence: string
          created_at?: string
          created_by: string
          description: string
          due_date: string
          id?: string
          notes?: string | null
          number?: never
          paid_at?: string | null
          paid_by?: string | null
          paid_cents?: number
          reference?: string | null
          reseller_id: string
          status?: string
          total_cents: number
          updated_at?: string
        }
        Update: {
          competence?: string
          created_at?: string
          created_by?: string
          description?: string
          due_date?: string
          id?: string
          notes?: string | null
          number?: never
          paid_at?: string | null
          paid_by?: string | null
          paid_cents?: number
          reference?: string | null
          reseller_id?: string
          status?: string
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_manual_charges_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_service_orders: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          items: NonNullable<Json>
          location: string | null
          notes: string | null
          number: number
          reseller_id: string
          service_date: string
          technician: string | null
          title: string
          total_cents: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          items: NonNullable<Json>
          location?: string | null
          notes?: string | null
          number?: number
          reseller_id: string
          service_date: string
          technician?: string | null
          title: string
          total_cents: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          items?: NonNullable<Json>
          location?: string | null
          notes?: string | null
          number?: number
          reseller_id?: string
          service_date?: string
          technician?: string | null
          title?: string
          total_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "reseller_service_orders_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_vehicle_counts: {
        Row: {
          breakdown: Json | null
          calculated_cents: number
          chip_count: number
          competence: string
          created_at: string
          created_by: string
          id: string
          notes: string | null
          reseller_id: string
          vehicles: number
        }
        ComputedFields: never
        Insert: {
          breakdown?: Json | null
          calculated_cents?: number
          chip_count?: number
          competence: string
          created_at?: string
          created_by: string
          id?: string
          notes?: string | null
          reseller_id: string
          vehicles: number
        }
        Update: {
          breakdown?: Json | null
          calculated_cents?: number
          chip_count?: number
          competence?: string
          created_at?: string
          created_by?: string
          id?: string
          notes?: string | null
          reseller_id?: string
          vehicles?: number
        }
        Relationships: [
          {
            foreignKeyName: "reseller_vehicle_counts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_vehicle_counts_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_vehicle_movements: {
        Row: {
          competence: string
          created_at: string
          created_by: string
          id: string
          kind: string
          notes: string | null
          quantity: number
          reason: string | null
          reseller_id: string
        }
        ComputedFields: never
        Insert: {
          competence: string
          created_at?: string
          created_by: string
          id?: string
          kind: string
          notes?: string | null
          quantity: number
          reason?: string | null
          reseller_id: string
        }
        Update: {
          competence?: string
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          notes?: string | null
          quantity?: number
          reason?: string | null
          reseller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_vehicle_movements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_vehicle_movements_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      resellers: {
        Row: {
          active: boolean
          band_cents: number[]
          base_vehicles: number
          chip_unit_cents: number
          contact_name: string | null
          created_at: string
          created_by: string
          document: string | null
          email: string | null
          fine_percent: number
          id: string
          interest_percent_month: number
          legal_name: string | null
          minimum_cents: number
          name: string
          notes: string | null
          phone: string | null
          pricing_mode: string
          revision: number
          trade_name: string | null
          updated_at: string
          updated_by: string
          vehicle_unit_cents: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          band_cents?: number[]
          base_vehicles?: number
          chip_unit_cents?: number
          contact_name?: string | null
          created_at?: string
          created_by: string
          document?: string | null
          email?: string | null
          fine_percent?: number
          id?: string
          interest_percent_month?: number
          legal_name?: string | null
          minimum_cents?: number
          name: string
          notes?: string | null
          phone?: string | null
          pricing_mode?: string
          revision?: number
          trade_name?: string | null
          updated_at?: string
          updated_by: string
          vehicle_unit_cents?: number
        }
        Update: {
          active?: boolean
          band_cents?: number[]
          base_vehicles?: number
          chip_unit_cents?: number
          contact_name?: string | null
          created_at?: string
          created_by?: string
          document?: string | null
          email?: string | null
          fine_percent?: number
          id?: string
          interest_percent_month?: number
          legal_name?: string | null
          minimum_cents?: number
          name?: string
          notes?: string | null
          phone?: string | null
          pricing_mode?: string
          revision?: number
          trade_name?: string | null
          updated_at?: string
          updated_by?: string
          vehicle_unit_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "resellers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resellers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_catalog: {
        Row: {
          active: boolean
          category: string
          charge_kind: string
          created_at: string
          default_cents: number
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          charge_kind?: string
          created_at?: string
          default_cents?: number
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          category?: string
          charge_kind?: string
          created_at?: string
          default_cents?: number
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      signup_requests: {
        Row: {
          cpf: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          cpf?: string | null
          created_at?: string
          email: string
          full_name: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
          username: string
        }
        Update: {
          cpf?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "signup_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_alert_log: {
        Row: {
          alert_key: string
          id: number
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          id?: number
          sent_at?: string
        }
        Update: {
          alert_key?: string
          id?: number
          sent_at?: string
        }
        Relationships: []
      }
      stock_requests: {
        Row: {
          alert_key: string
          cancelled_at: string | null
          carrier_id: string | null
          id: string
          min_at_request: number
          note: string | null
          quantity_to_buy: number
          requested_at: string
          requested_by: string | null
          stock_at_request: number
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          cancelled_at?: string | null
          carrier_id?: string | null
          id?: string
          min_at_request?: number
          note?: string | null
          quantity_to_buy?: number
          requested_at?: string
          requested_by?: string | null
          stock_at_request?: number
          supplier_id: string
        }
        Update: {
          alert_key?: string
          cancelled_at?: string | null
          carrier_id?: string | null
          id?: string
          min_at_request?: number
          note?: string | null
          quantity_to_buy?: number
          requested_at?: string
          requested_by?: string | null
          stock_at_request?: number
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_requests_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "carriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_requests_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_carriers: {
        Row: {
          carrier_id: string
          created_at: string
          min_stock: number | null
          no_new_orders: boolean
          stock_alert_enabled: boolean
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          carrier_id: string
          created_at?: string
          min_stock?: number | null
          no_new_orders?: boolean
          stock_alert_enabled?: boolean
          supplier_id: string
        }
        Update: {
          carrier_id?: string
          created_at?: string
          min_stock?: number | null
          no_new_orders?: boolean
          stock_alert_enabled?: boolean
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_carriers_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "carriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_carriers_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_stock_acks: {
        Row: {
          acknowledged_at: string
          acknowledged_by: string
          min_stock_at_ack: number
          stock_at_ack: number
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          acknowledged_by: string
          min_stock_at_ack: number
          stock_at_ack: number
          supplier_id: string
        }
        Update: {
          acknowledged_at?: string
          acknowledged_by?: string
          min_stock_at_ack?: number
          stock_at_ack?: number
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_stock_acks_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_stock_acks_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: true
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          active: boolean
          cancellation_email: string | null
          company_name: string
          contact_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          min_stock: number
          no_new_orders: boolean
          notes: string | null
          phone: string | null
          stock_alert_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cancellation_email?: string | null
          company_name: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          min_stock?: number
          no_new_orders?: boolean
          notes?: string | null
          phone?: string | null
          stock_alert_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          cancellation_email?: string | null
          company_name?: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          min_stock?: number
          no_new_orders?: boolean
          notes?: string | null
          phone?: string | null
          stock_alert_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppliers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      fleet: { Args: { uid: string; p: Json }; Returns: Json }
      classify_free_batch: { Args: {p_rows:Json; p_kind:string}; Returns: number }
      classify_free_line: { Args: {p_id:string; p_revision:number;p_kind:string}; Returns: undefined }
      accept_invite: {
        Args: {
          p_cpf?: string
          p_email: string
          p_full_name: string
          p_password: string
          p_token: string
          p_username: string
        }
        Returns: Json
      }
      ack_alert: { Args: { p_key: string }; Returns: undefined }
      ack_stock_request: {
        Args: {
          p_actor?: string
          p_alert_key: string
          p_note?: string
          p_quantity?: number
        }
        Returns: Json
      }
      ack_supplier_stock_alert: { Args: { p_id: string }; Returns: undefined }
      add_disposal_reason: { Args: { p_label: string }; Returns: string }
      add_reseller_movement: {
        Args: {
          p_competence: string
          p_kind: string
          p_notes?: string
          p_quantity: number
          p_reason?: string
          p_reseller: string
        }
        Returns: number
      }
      admin_set_cpf: {
        Args: { p_cpf: string; p_user: string }
        Returns: undefined
      }
      alert_signature: { Args: { p_key: string }; Returns: Json }
      alertar_tarefas_pendentes: { Args: { p_actor?: string }; Returns: Json }
      alerts_feed: { Args: Record<PropertyKey, never>; Returns: Json }
      approve_signup: {
        Args: { p_role?: string; p_user: string }
        Returns: Json
      }
      cancel_customer_line: {
        Args: {p_chip:string; p_customer:string; p_revision:number; p_reason:string}
        Returns: undefined
      }
      deactivate_reviewed_customer: {
        Args: {p_id:string; p_revision:number; p_lines:Json}
        Returns: undefined
      }
      assign_with_installation: {
        Args: {
          p_tracker_model?: string
          p_technician?: string
          p_installation_date?: string
          p_mode?:string
          p_months?:number
          p_start?:string
          p_due?:string
          p_chip: string
          p_confirm?: boolean
          p_customer: string
          p_expected_customer: string
          p_imei?: string
          p_model?: string
          p_plate?: string
          p_revision: number
          p_sale_cents?: number
        }
        Returns: undefined
      }
      assign_service_plan: {
        Args: {
          p_mode:string
          p_months:number
          p_start:string
          p_due:string
          p_chip: string
          p_confirm?: boolean
          p_customer: string
          p_expected_customer: string
          p_imei?: string
          p_model?: string
          p_plate?: string
          p_revision: number
          p_sale_cents?: number
        }
        Returns: undefined
      }
      assign_chip: {
        Args: {
          p_chip: string
          p_confirm?: boolean
          p_customer: string
          p_expected_customer: string
          p_imei?: string
          p_model?: string
          p_plate?: string
          p_revision: number
          p_sale_cents?: number
        }
        Returns: undefined
      }
      base_national_holidays: {
        Args: { y: number }
        Returns: {
          day: string
          name: string
        }[]
      }
      bridge_secret_ok: { Args: { p_secret: string }; Returns: boolean }
      build_service_order: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      busca_global: { Args: { p_limit?: number; p_q: string }; Returns: Json }
      business_deadline: {
        Args: { p_hours?: number; p_start: string }
        Returns: string
      }
      business_seconds: {
        Args: { p_end: string; p_start: string }
        Returns: number
      }
      cancel_chip_import: { Args: { p_import_id: string }; Returns: Json }
      cancel_chips_bulk: {
        Args: {
          p_actor?: string
          p_chip_ids: string[]
          p_note?: string
          p_send_email?: boolean
        }
        Returns: Json
      }
      cancelamentos_painel: { Args: Record<PropertyKey, never>; Returns: Json }
      cancellation_batches_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      cancellation_candidates: { Args: { p_data?: Json }; Returns: Json }
      cancellation_fee: { Args: Record<PropertyKey, never>; Returns: number }
      change_chip_holder: {
        Args: {
          p_chip: string
          p_customer: string
          p_expected_customer: string
          p_reason: string
          p_revision: number
        }
        Returns: undefined
      }
      check_chip_imei_conflicts: {
        Args: { p_exclude_id?: string; p_imei: string }
        Returns: Json
      }
      check_email_setup: { Args: Record<PropertyKey, never>; Returns: Json }
      chip_action: {
        Args: {
          p_action: string
          p_activation_date?: string
          p_id: string
          p_revision: number
        }
        Returns: string
      }
      chip_binding_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      chip_finance_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      chip_holder_label: {
        Args: { p_client: string; p_reseller: string }
        Returns: string
      }
      chip_price_history: { Args: { p_limit?: number }; Returns: Json }
      chips_por_fornecedor:
        | { Args: Record<PropertyKey, never>; Returns: Json }
        | { Args: { p_supplier_id: string }; Returns: Json }
      chips_sem_valor: { Args: Record<PropertyKey, never>; Returns: Json }
      chips_sem_venda: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_edit: {
        Args: { p_actor?: string; p_id: string; p_kind: string }
        Returns: Json
      }
      claim_task: { Args: { p_actor?: string; p_id: string }; Returns: Json }
      clientes_resumo: { Args: Record<PropertyKey, never>; Returns: Json }
      close_reseller_competence: {
        Args: { p_competence: string }
        Returns: Json
      }
      close_reseller_count_and_register_invoice: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      close_reseller_invoice: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      complete_task_with_result: {
        Args: {
          p_activation?: string
          p_actor?: string
          p_note?: string
          p_result: string
          p_task: string
        }
        Returns: Json
      }
      conference_check: {
        Args: {
          p_activation?: string
          p_chip: string
          p_confirm?: boolean
          p_notes?: string
          p_result: string
          p_revision: number
        }
        Returns: undefined
      }
      confirm_cancellation: {
        Args: {
          p_chip: string
          p_kind: string
          p_notes?: string
          p_replacement?: string
          p_revision: number
        }
        Returns: Json
      }
      confirm_chip_import: {
        Args: { p_confirm: boolean; p_import_id: string }
        Returns: Json
      }
      confirm_signup_email: { Args: { p_user: string }; Returns: boolean }
      create_carrier: {
        Args: { p_name: string }
        Returns: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "carriers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_chip_import: {
        Args: {
          p_allow_duplicate_lines?: boolean
          p_column_mapping?: Json
          p_file_format: string
          p_file_hash: string
          p_file_name: string
          p_total_rows: number
        }
        Returns: string
      }
      create_invite: {
        Args: { p_dias?: number; p_note?: string }
        Returns: Json
      }
      create_personal_task: { Args: { p_payload: Json }; Returns: string }
      create_reseller_installment_plan: {
        Args: {
          p_cadence: string
          p_count: number
          p_description: string
          p_first_due: string
          p_kind: string
          p_notes: string
          p_reseller: string
          p_total_cents: number
        }
        Returns: string
      }
      create_reseller_service_order: {
        Args: {
          p_date: string
          p_items: Json
          p_location: string
          p_notes: string
          p_reseller: string
          p_technician: string
          p_title: string
        }
        Returns: Json
      }
      customer_active: {
        Args: { p_active: boolean; p_id: string; p_revision: number }
        Returns: undefined
      }
      customer_event: {
        Args: {
          p_action: string
          p_after: Json
          p_before: Json
          p_chip: string
          p_id: string
        }
        Returns: undefined
      }
      daily_digest: { Args: { p_actor?: string }; Returns: Json }
      dashboard_geral: { Args: Record<PropertyKey, never>; Returns: Json }
      deactivate_push_tokens: { Args: { p_tokens: string[] }; Returns: number }
      delete_personal_task: { Args: { p_id: string }; Returns: undefined }
      delete_service_item: {
        Args: { p_actor?: string; p_id: string }
        Returns: Json
      }
      delete_test_chip: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      discard_chip: {
        Args: {
          p_cpf?: string
          p_id: string
          p_note?: string
          p_reason: string
          p_revision: number
        }
        Returns: string
      }
      dispatch_email_queue: { Args: { p_limit?: number }; Returns: Json }
      dispatch_personal_reminders: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      disposal_reason_options: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      easter_date: { Args: { y: number }; Returns: string }
      easter_sunday: { Args: { p_ano: number }; Returns: string }
      edit_locks_now: { Args: { p_kind?: string }; Returns: Json }
      effective_holidays: {
        Args: { y: number }
        Returns: {
          active: boolean
          custom: boolean
          day: string
          name: string
          revision: number
        }[]
      }
      email_secret_status: { Args: Record<PropertyKey, never>; Returns: Json }
      enviar_fila_email: { Args: { p_limit?: number }; Returns: Json }
      export_data: {
        Args: { p_filter: Json; p_format: string; p_module: string }
        Returns: Json
      }
      finish_chip_import: { Args: { p_import_id: string }; Returns: Json }
      firebase_account_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      firebase_secret_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      firebase_service_account: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      firebase_web_config: { Args: Record<PropertyKey, never>; Returns: Json }
      firebase_web_public: { Args: Record<PropertyKey, never>; Returns: Json }
      generate_reseller_invoice: {
        Args: { p_competence: string; p_notes?: string; p_reseller: string }
        Returns: string
      }
      gerar_aviso_sem_venda: { Args: Record<PropertyKey, never>; Returns: Json }
      gerar_avisos_estoque: { Args: Record<PropertyKey, never>; Returns: Json }
      gerar_tarefas_pendentes: { Args: { p_actor?: string }; Returns: Json }
      get_chip_import_progress: { Args: { p_import_id: string }; Returns: Json }
      get_price_table: { Args: Record<PropertyKey, never>; Returns: Json }
      get_settings: { Args: Record<PropertyKey, never>; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hoje_e_dia_util: { Args: Record<PropertyKey, never>; Returns: boolean }
      imei_em_uso: { Args: { p_chip?: string; p_imei: string }; Returns: Json }
      import_chips: {
        Args: {
          p_allow_duplicate_lines?: boolean
          p_confirm: boolean
          p_file: string
          p_id: string
          p_rows: Json
        }
        Returns: Json
      }
      invite_info: { Args: { p_token: string }; Returns: Json }
      is_active_admin: { Args: { _user_id: string }; Returns: boolean }
      is_active_user: { Args: { _user_id: string }; Returns: boolean }
      is_dia_util: { Args: { p_dia: string }; Returns: boolean }
      is_feriado: { Args: { p_dia: string }; Returns: string }
      jornada_hoje: { Args: Record<PropertyKey, never>; Returns: Json }
      limpar_realtime_pings: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      linhas_em_cancelamento: { Args: { p_limite?: number }; Returns: Json }
      linhas_para_reativar: { Args: { p_data?: Json }; Returns: Json }
      list_admin_notices: { Args: Record<PropertyKey, never>; Returns: Json }
      list_audit: { Args: { p_page?: number }; Returns: Json }
      list_cancellation_attempts: {
        Args: { p_chip: string }
        Returns: {
          attempt_number: number
          deadline: string
          hours_left: number
          notes: string
          resolved_at: string
          resolved_by_name: string
          result: string
          sent_at: string
        }[]
      }
      list_chips: { Args: { p_filter?: Json }; Returns: Json }
      list_conferences: { Args: { p_filter?: Json }; Returns: Json }
      customer_monthly_total: { Args: { p_customer: string }; Returns: number }
      list_customers: { Args: { p_filter?: Json }; Returns: Json }
      list_invites: { Args: Record<PropertyKey, never>; Returns: Json }
      list_push_devices: { Args: Record<PropertyKey, never>; Returns: Json }
      list_service_catalog: { Args: Record<PropertyKey, never>; Returns: Json }
      marca_padrao: { Args: Record<PropertyKey, never>; Returns: Json }
      marca_publica: { Args: Record<PropertyKey, never>; Returns: Json }
      mark_admin_notice_read: { Args: { p_id: string }; Returns: number }
      mark_all_admin_notices_read: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_notification_sent: {
        Args: { p_error?: string; p_id: number; p_ok: boolean }
        Returns: undefined
      }
      mark_reseller_invoice_paid: {
        Args: { p_invoice: string; p_notes?: string; p_paid_cents?: number }
        Returns: Json
      }
      my_admin_notices: { Args: Record<PropertyKey, never>; Returns: Json }
      my_admin_notices_historico: { Args: { p_limite?: number }; Returns: Json }
      my_admin_notices_pendentes: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      my_personal_tasks: {
        Args: { p_incluir_concluidas?: boolean }
        Returns: Json
      }
      my_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      my_sync_state: { Args: Record<PropertyKey, never>; Returns: Json }
      my_tasks: { Args: { p_filter?: Json }; Returns: Json }
      normalize_iccid: { Args: { p: string }; Returns: string }
      normalize_name: { Args: { t: string }; Returns: string }
      notice_targets: { Args: Record<PropertyKey, never>; Returns: Json }
      notification_reach: { Args: Record<PropertyKey, never>; Returns: Json }
      notification_recipients: {
        Args: { p_channel: string }
        Returns: {
          email: string
          nome: string
          user_id: string
        }[]
      }
      notification_sync_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      notify_new_task: {
        Args: { p_actor?: string; p_task: string }
        Returns: Json
      }
      notify_ping: {
        Args: {
          p_body: string
          p_href?: string
          p_kind: string
          p_target: string
          p_title: string
        }
        Returns: undefined
      }
      pay_reseller_manual_charge: {
        Args: { p_charge: string; p_notes?: string }
        Returns: Json
      }
      pedido_linhas: { Args: { p_batch: string }; Returns: Json }
      pending_notifications: { Args: { p_limit?: number }; Returns: Json }
      preview_import_rows: { Args: { p_rows: Json }; Returns: Json }
      preview_reseller_count: {
        Args: { p_chip_count: number; p_reseller: string; p_vehicles: number }
        Returns: Json
      }
      price_chip: {
        Args: { p_chip: string; p_custo: number; p_venda: number }
        Returns: undefined
      }
      price_chips_bulk: { Args: { p_data: Json }; Returns: Json }
      price_raise_apply: { Args: { p_data: Json }; Returns: Json }
      price_raise_preview: { Args: { p_data: Json }; Returns: Json }
      price_raise_targets: {
        Args: { p_data: Json }
        Returns: {
          cost_cents: number
          id: string
          sale_cents: number
        }[]
      }
      price_raise_value: {
        Args: {
          p_atual: number
          p_modo: string
          p_percentual: number
          p_valor: number
        }
        Returns: number
      }
      process_chip_import_batch: {
        Args: { p_batch_number: number; p_import_id: string }
        Returns: Json
      }
      proximo_dia_util: { Args: { p_dia: string }; Returns: string }
      proximo_horario_tarefa: { Args: { p_agora?: string }; Returns: string }
      push_active_tokens: { Args: { p_user?: string }; Returns: Json }
      queue_notification: {
        Args: {
          p_body: string
          p_channel: string
          p_data?: Json
          p_title: string
        }
        Returns: number
      }
      reconcile_email_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      record_reseller_manual_charge: {
        Args: {
          p_competence: string
          p_description: string
          p_due_date: string
          p_notes?: string
          p_reference?: string
          p_reseller: string
          p_total_cents: number
        }
        Returns: Json
      }
      refresh_chip_import_totals: {
        Args: { p_import_id: string }
        Returns: undefined
      }
      register_push_device: {
        Args: { p_platform: string; p_token: string; p_user_agent?: string }
        Returns: string
      }
      register_reseller_installment_payment: {
        Args: { p_amount_cents: number; p_installment: string }
        Returns: Json
      }
      register_signup_request: {
        Args: {
          p_cpf?: string
          p_email: string
          p_full_name: string
          p_user: string
          p_username: string
        }
        Returns: Json
      }
      reject_signup: {
        Args: { p_note?: string; p_user: string }
        Returns: Json
      }
      release_edit: {
        Args: { p_actor?: string; p_id: string; p_kind: string }
        Returns: Json
      }
      release_task: {
        Args: { p_actor?: string; p_id: string }
        Returns: undefined
      }
      reseller_billed_chip_statuses: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      reseller_billed_chips: { Args: { p_reseller: string }; Returns: number }
      reseller_cancellations: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      reseller_chip_summary: {
        Args: { p_competence?: string; p_reseller: string }
        Returns: Json
      }
      reseller_count_snapshot: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      reseller_current_vehicles: {
        Args: { p_competence?: string; p_reseller: string }
        Returns: number
      }
      reseller_cycle: { Args: { p_competence: string }; Returns: Json }
      reseller_dashboard: { Args: Record<PropertyKey, never>; Returns: Json }
      reseller_detail: {
        Args: { p_competence?: string; p_reseller: string }
        Returns: Json
      }
      reseller_invoice_detail: { Args: { p_invoice: string }; Returns: Json }
      reseller_late_charges: {
        Args: {
          p_amount_cents: number
          p_days_late: number
          p_fine_percent: number
          p_interest_percent_month: number
        }
        Returns: Json
      }
      reseller_lines_summary: { Args: { p_reseller?: string }; Returns: Json }
      reseller_monthly_report: {
        Args: { p_competence: string; p_reseller: string }
        Returns: Json
      }
      reseller_vehicles_raw: {
        Args: {
          p_band_cents: number[]
          p_mode: string
          p_unit_cents: number
          p_vehicles: number
        }
        Returns: number
      }
      reseller_vehicles_subtotal: {
        Args: { p_band_cents: number[]; p_vehicles: number }
        Returns: number
      }
      resend_cancellation: {
        Args: { p_chip: string; p_notes?: string; p_revision: number }
        Returns: number
      }
      resolve_import_customer: { Args: { p_value: string }; Returns: string }
      revert_inactive_to_canceled: {
        Args: { p_cpf?: string; p_effective: string; p_id: string }
        Returns: string
      }
      revoke_invite: { Args: { p_token: string }; Returns: undefined }
      rotina_proxima: { Args: { p_id: string }; Returns: undefined }
      save_carrier: {
        Args: { p_id: string; p_name: string }
        Returns: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "carriers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_chip: {
        Args: { p_data: Json; p_duplicate_ids?: string[] }
        Returns: string
      }
      save_chip_with_holder: {
        Args: {
          p_customer: string
          p_data: Json
          p_duplicate_ids: string[]
          p_expected: string
          p_reason: string
        }
        Returns: string
      }
      save_customer: { Args: { p_data: Json }; Returns: string }
      save_firebase_web_config: { Args: { p_value: Json }; Returns: Json }
      save_holiday: {
        Args: {
          p_active: boolean
          p_calendar_revision: number
          p_day: string
          p_name: string
          p_revision: number
        }
        Returns: undefined
      }
      save_no_new_orders: {
        Args: {
          p_actor?: string
          p_carrier_id: string
          p_no_new_orders: boolean
          p_supplier_id: string
        }
        Returns: Json
      }
      save_price_table: { Args: { p_data: Json }; Returns: Json }
      save_reseller: {
        Args: { p_data: Json; p_id: string; p_revision: number }
        Returns: string
      }
      save_reseller_charges: {
        Args: { p_items: Json; p_reseller: string }
        Returns: number
      }
      save_reseller_count: {
        Args: {
          p_chip_count: number
          p_competence: string
          p_notes: string
          p_reseller: string
          p_vehicles: number
        }
        Returns: number
      }
      save_service_item: {
        Args: { p_actor?: string; p_data: Json }
        Returns: string
      }
      save_settings: {
        Args: { p_section: string; p_value: Json }
        Returns: undefined
      }
      save_smtp_config: { Args: { p_value: Json }; Returns: Json }
      save_stock_min: {
        Args: {
          p_actor?: string
          p_carrier_id: string
          p_enabled?: boolean
          p_min_stock: number
          p_supplier_id: string
        }
        Returns: Json
      }
      save_supplier: {
        Args: {
          p_carrier_ids: string[]
          p_company_name: string
          p_contact_name: string
          p_email: string
          p_id: string
          p_notes: string
          p_phone: string
        }
        Returns: string
      }
      save_supplier_cancellation_email: {
        Args: { p_actor?: string; p_email: string; p_id: string }
        Returns: Json
      }
      save_supplier_stock_alert: {
        Args: {
          p_actor?: string
          p_enabled: boolean
          p_id: string
          p_min_stock: number
        }
        Returns: undefined
      }
      save_task: { Args: { p_payload: Json }; Returns: string }
      send_admin_notice: {
        Args: {
          p_apps?: Json
          p_body: string
          p_channels: string[]
          p_scope: string
          p_target: string
          p_title: string
        }
        Returns: Json
      }
      send_mail_now: {
        Args: { p_subject: string; p_text: string; p_to: string }
        Returns: Json
      }
      send_reseller_report_email: {
        Args: {
          p_anexos: Json
          p_assunto?: string
          p_competence: string
          p_reseller: string
          p_texto?: string
        }
        Returns: Json
      }
      set_carrier_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "carriers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_email_provider_secret: {
        Args: { p_secret: string }
        Returns: undefined
      }
      set_firebase_secret: { Args: { p_b64: string }; Returns: undefined }
      set_firebase_service_account: { Args: { p_json: string }; Returns: Json }
      set_reseller_chips: {
        Args: { p_chips: string[]; p_reseller: string; p_vinculo: boolean }
        Returns: number
      }
      set_smtp_password: { Args: { p_senha: string }; Returns: undefined }
      set_supplier_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      set_task_status: {
        Args: {
          p_actor?: string
          p_id: string
          p_note?: string
          p_status: string
        }
        Returns: undefined
      }
      set_user_cpf: {
        Args: { p_actor?: string; p_cpf: string; p_user_id: string }
        Returns: string
      }
      signup_pending_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      signup_requests_list: { Args: Record<PropertyKey, never>; Returns: Json }
      smtp_config: { Args: Record<PropertyKey, never>; Returns: Json }
      smtp_status: { Args: Record<PropertyKey, never>; Returns: Json }
      smtp_test_result: { Args: { p_request: number }; Returns: Json }
      stage_chip_import_rows: {
        Args: { p_import_id: string; p_rows: Json }
        Returns: Json
      }
      stock_board: { Args: Record<PropertyKey, never>; Returns: Json }
      stock_min_efetivo: {
        Args: { p_carrier: string; p_supplier: string }
        Returns: number
      }
      stock_pairs_state: {
        Args: Record<PropertyKey, never>
        Returns: {
          aguardando: number
          alert_key: string
          alerta_ligado: boolean
          carrier_id: string
          carrier_name: string
          contact_name: string
          disponiveis: number
          email: string
          estoque: number
          falta: number
          inativas: number
          minimo: number
          nao_pedir: boolean
          pedido_pendente: boolean
          phone: string
          precisa_aviso: boolean
          situacao: string
          supplier_id: string
          supplier_name: string
        }[]
      }
      stock_request_pausada: {
        Args: { p_carrier: string; p_supplier: string }
        Returns: boolean
      }
      stock_requests_list: { Args: { p_supplier?: string }; Returns: Json }
      supplier_snapshot: { Args: { _id: string }; Returns: Json }
      supplier_stock_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      sync_daily_tasks: { Args: { p_actor?: string }; Returns: Json }
      test_smtp_config: { Args: { p_to: string }; Returns: Json }
      unaccent_soft: { Args: { p_text: string }; Returns: string }
      unack_alert: { Args: { p_key: string }; Returns: undefined }
      unack_supplier_stock_alert: { Args: { p_id: string }; Returns: undefined }
      undo_stock_request: {
        Args: { p_actor?: string; p_request_id: string }
        Returns: Json
      }
      unregister_push_device: { Args: { p_token: string }; Returns: undefined }
      update_personal_task: {
        Args: { p_id: string; p_payload: Json }
        Returns: undefined
      }
      user_cpfs: { Args: { p_actor?: string; p_ids: string[] }; Returns: Json }
      valid_document: { Args: { v: string }; Returns: boolean }
      validate_chip_import_batch: {
        Args: { p_batch_number: number; p_import_id: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "administrador" | "colaborador"
      chip_status:
        | "aguardando_ativacao"
        | "ativo"
        | "em_cancelamento"
        | "cancelado"
        | "reativacao_solicitada"
        | "inativo"
        | "descartado"
      task_kind:
        | "conferir_cancelamento"
        | "conferir_ativacao"
        | "conferir_reativacao"
        | "manual"
        | "estoque_baixo"
        | "agenda_vencida"
        | "agenda_hoje"
      task_status: "pendente" | "concluida" | "cancelada"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["administrador", "colaborador"],
      chip_status: [
        "aguardando_ativacao",
        "ativo",
        "em_cancelamento",
        "cancelado",
        "reativacao_solicitada",
        "inativo",
        "descartado",
      ],
      task_kind: [
        "conferir_cancelamento",
        "conferir_ativacao",
        "conferir_reativacao",
        "manual",
        "estoque_baixo",
        "agenda_vencida",
        "agenda_hoje",
      ],
      task_status: ["pendente", "concluida", "cancelada"],
    },
  },
} as const
