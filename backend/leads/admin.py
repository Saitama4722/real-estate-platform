from django.contrib import admin

from leads.models import (
    Lead,
    LeadActionLog,
    LeadComment,
    LeadNote,
    LeadPhoneRevealLog,
    LeadStatusHistory,
)


@admin.register(LeadPhoneRevealLog)
class LeadPhoneRevealLogAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "lead",
        "revealed_by",
        "ip_address",
        "revealed_at",
    )
    list_filter = ("revealed_at",)
    raw_id_fields = ("lead", "revealed_by")
    readonly_fields = ("revealed_at",)

    def has_add_permission(self, request):
        return False


@admin.register(LeadNote)
class LeadNoteAdmin(admin.ModelAdmin):
    list_display = ("id", "lead", "author", "created_at")
    search_fields = ("text",)
    raw_id_fields = ("lead", "author")
    readonly_fields = ("created_at", "updated_at")
    fieldsets = (
        (None, {"fields": ("lead", "author", "text")}),
        ("Даты", {"fields": ("created_at", "updated_at")}),
    )


@admin.register(LeadActionLog)
class LeadActionLogAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "lead",
        "action_type",
        "user",
        "created_at",
    )
    list_filter = ("action_type",)
    search_fields = ("description",)
    raw_id_fields = ("lead", "user")
    readonly_fields = ("created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(LeadComment)
class LeadCommentAdmin(admin.ModelAdmin):
    list_display = ("id", "lead", "author_user", "created_at")
    search_fields = ("text",)
    raw_id_fields = ("lead", "author_user")
    readonly_fields = ("created_at", "updated_at")
    fieldsets = (
        (None, {"fields": ("lead", "author_user", "text")}),
        ("Даты", {"fields": ("created_at", "updated_at")}),
    )


@admin.register(LeadStatusHistory)
class LeadStatusHistoryAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "lead",
        "previous_status",
        "new_status",
        "changed_by",
        "created_at",
    )
    list_filter = ("new_status", "previous_status")
    raw_id_fields = ("lead", "changed_by")
    readonly_fields = (
        "lead",
        "previous_status",
        "new_status",
        "changed_by",
        "created_at",
        "updated_at",
    )
    fieldsets = (
        (None, {"fields": ("lead", "previous_status", "new_status", "changed_by")}),
        ("Даты", {"fields": ("created_at", "updated_at")}),
    )

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "client_name",
        "client_phone",
        "status",
        "priority",
        "source",
        "property",
        "agency",
        "assigned_realtor",
        "created_at",
    )
    list_filter = ("status", "priority", "source")
    search_fields = ("client_name", "client_phone", "id")
    raw_id_fields = ("property", "assigned_realtor", "agency")
    # The consent record is evidence: shown, never editable.
    readonly_fields = (
        "created_at",
        "updated_at",
        "personal_data_consent_at",
        "personal_data_consent_version",
        "personal_data_consent_ip",
    )
    fieldsets = (
        (
            "Клиент",
            {"fields": ("client_name", "client_phone", "client_message")},
        ),
        (
            "Обработка",
            {"fields": ("status", "priority", "source", "processed_at")},
        ),
        (
            "Привязки",
            {"fields": ("property", "agency", "assigned_realtor")},
        ),
        (
            "Согласие на обработку персональных данных (152-ФЗ)",
            {
                "fields": (
                    "personal_data_consent_at",
                    "personal_data_consent_version",
                    "personal_data_consent_ip",
                )
            },
        ),
        ("Даты", {"fields": ("created_at", "updated_at")}),
    )

    def save_model(self, request, obj, form, change):
        previous_status = None
        previous_owner_id = None
        if change and obj.pk:
            previous_status, previous_owner_id = (
                Lead.objects.filter(pk=obj.pk)
                .values_list("status", "assigned_realtor_id")
                .first()
                or (None, None)
            )
        super().save_model(request, obj, form, change)
        user = (
            request.user
            if getattr(request, "user", None) and request.user.is_authenticated
            else None
        )
        # Reassignment by staff: the new realtor gets «заявка назначена вам»,
        # everyone else's bell entries for it go; cleared → back to the queue.
        if change and previous_owner_id != obj.assigned_realtor_id:
            from common import crm_notify
            from leads.choices import LeadActionType
            from leads.models import LeadActionLog

            new_owner = obj.assigned_realtor
            LeadActionLog.objects.create(
                lead=obj,
                user=user,
                action_type=LeadActionType.ASSIGNED,
                description=(
                    f"Ответственный назначен: {new_owner}" if new_owner
                    else "Ответственный снят, заявка в общих"
                ),
            )
            crm_notify.on_lead_owner_changed(
                obj, previous_owner_id, new_owner, by_self=False
            )
        elif not change:
            from django.db import transaction

            from common import crm_notify

            transaction.on_commit(
                lambda: crm_notify.run_safely(crm_notify.notify_new_lead, obj)
            )
        if not change:
            LeadStatusHistory.record(
                lead=obj,
                previous_status=None,
                new_status=obj.status,
                changed_by=user,
            )
        elif previous_status is not None and previous_status != obj.status:
            LeadStatusHistory.record(
                lead=obj,
                previous_status=previous_status,
                new_status=obj.status,
                changed_by=user,
            )
