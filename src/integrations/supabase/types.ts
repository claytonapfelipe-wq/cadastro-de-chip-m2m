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
      audit_log: {
        Row: {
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
      chips: {
        Row: {
          activation_date: string | null
          activation_deadline: string | null
          cancellation_effective_at: string | null
          cancellation_sent_at: string | null
          carrier_id: string
          client_id: string | null
          created_at: string
          created_by: string
          iccid: string
          id: string
          imei: string | null
          last_connection_at: string | null
          msisdn: string | null
          notes: string | null
          purchase_date: string
          revision: number
          status: Database["public"]["Enums"]["chip_status"]
          supplier_id: string
          updated_at: string
          updated_by: string
          vehicle_model: string | null
          vehicle_plate: string | null
        }
        ComputedFields: never
        Insert: {
          activation_date?: string | null
          activation_deadline?: never
          cancellation_effective_at?: string | null
          cancellation_sent_at?: string | null
          carrier_id: string
          client_id?: string | null
          created_at?: string
          created_by: string
          iccid: string
          id?: string
          imei?: string | null
          last_connection_at?: string | null
          msisdn?: string | null
          notes?: string | null
          purchase_date: string
          revision?: number
          status?: Database["public"]["Enums"]["chip_status"]
          supplier_id: string
          updated_at?: string
          updated_by: string
          vehicle_model?: string | null
          vehicle_plate?: string | null
        }
        Update: {
          activation_date?: string | null
          activation_deadline?: never
          cancellation_effective_at?: string | null
          cancellation_sent_at?: string | null
          carrier_id?: string
          client_id?: string | null
          created_at?: string
          created_by?: string
          iccid?: string
          id?: string
          imei?: string | null
          last_connection_at?: string | null
          msisdn?: string | null
          notes?: string | null
          purchase_date?: string
          revision?: number
          status?: Database["public"]["Enums"]["chip_status"]
          supplier_id?: string
          updated_at?: string
          updated_by?: string
          vehicle_model?: string | null
          vehicle_plate?: string | null
        }
        Relationships: [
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
            foreignKeyName: "chips_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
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
          created_at: string
          file_name: string
          id: string
          request_hash: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          file_name: string
          id: string
          request_hash?: string
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          file_name?: string
          id?: string
          request_hash?: string
          result?: NonNullable<Json>
        }
        Relationships: []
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
      profiles: {
        Row: {
          active: boolean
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
      supplier_carriers: {
        Row: {
          carrier_id: string
          created_at: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          carrier_id: string
          created_at?: string
          supplier_id: string
        }
        Update: {
          carrier_id?: string
          created_at?: string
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
      suppliers: {
        Row: {
          active: boolean
          company_name: string
          contact_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          min_stock: number
          notes: string | null
          phone: string | null
          stock_alert_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          company_name: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          min_stock?: number
          notes?: string | null
          phone?: string | null
          stock_alert_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          company_name?: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          min_stock?: number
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
      assign_chip: {
        Args: {
          p_chip: string
          p_confirm?: boolean
          p_customer: string
          p_expected_customer: string
          p_model?: string
          p_plate?: string
          p_revision: number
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
      business_deadline: {
        Args: { p_hours?: number; p_start: string }
        Returns: string
      }
      business_seconds: {
        Args: { p_end: string; p_start: string }
        Returns: number
      }
      chip_action: {
        Args: {
          p_action: string
          p_activation_date?: string
          p_id: string
          p_revision: number
        }
        Returns: string
      }
      chip_binding_overview: { Args: never; Returns: Json }
      chip_holder_label: {
        Args: { p_client: string; p_reseller: string }
        Returns: string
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
      easter_date: { Args: { y: number }; Returns: string }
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
      export_data: {
        Args: { p_filter: Json; p_format: string; p_module: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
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
      is_active_admin: { Args: { _user_id: string }; Returns: boolean }
      is_active_user: { Args: { _user_id: string }; Returns: boolean }
      list_chips: { Args: { p_filter?: Json }; Returns: Json }
      list_conferences: { Args: { p_filter?: Json }; Returns: Json }
      list_customers: { Args: { p_filter?: Json }; Returns: Json }
      normalize_iccid: { Args: { p: string }; Returns: string }
      normalize_name: { Args: { t: string }; Returns: string }
      preview_import_rows: { Args: { p_rows: Json }; Returns: Json }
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
      save_customer: { Args: { p_data: Json }; Returns: string }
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
      save_supplier_stock_alert: {
        Args: { p_enabled: boolean; p_id: string; p_min_stock: number }
        Returns: undefined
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
      set_supplier_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      supplier_snapshot: { Args: { _id: string }; Returns: Json }
      supplier_stock_summary: { Args: never; Returns: Json }
      valid_document: { Args: { v: string }; Returns: boolean }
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
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    & DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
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
    ? keyof DatabaseWithoutInternals[DefaultSchemaCompositeTypesNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName] extends {
      Row: infer R
    }
    ? R
    : never
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions] extends {
        Row: infer R
      }
    ? R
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
      ],
    },
  },
} as const
