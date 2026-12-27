"use client";

import React, { useState } from "react";
import { Clock, Briefcase, Plus, Trash2, DollarSign, User } from "lucide-react";
import { useOnboardingStore } from "./CallColleagueContext";
import { Card, Button, Badge, Input, Select } from "./ui";

export const Step2Services: React.FC = () => {
  const { services, addService, removeService, nextStep, prevStep } =
    useOnboardingStore();

  const [name, setName] = useState("");
  const [staffMember, setStaffMember] = useState("");
  const [price, setPrice] = useState("");
  const [duration, setDuration] = useState("45");
  const [description, setDescription] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !price) return;

    addService({
      id: `srv_${Date.now()}`,
      name: name.trim(),
      staffMember: staffMember.trim() || "Any Available Specialist",
      price: Number(price),
      durationMinutes: Number(duration),
      description:
        description.trim() || "Standard booking service handled by AI.",
    });

    setName("");
    setStaffMember("");
    setPrice("");
    setDescription("");
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <Badge variant="info" className="mb-2">
              Step 2 of 6
            </Badge>
            <h2 className="text-2xl font-bold text-white">
              Services, Pricing & Staff Assignment
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Your AI colleague quotes these exact prices, durations, and
              assigned specialists when callers ask.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowAddForm(!showAddForm)}
          >
            <Plus className="w-4 h-4" />{" "}
            {showAddForm ? "Close Form" : "Add Custom Service"}
          </Button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAdd}
            className="p-5 rounded-xl bg-[#14B8A6]/10 border border-[#14B8A6]/30 space-y-4 mb-6"
          >
            <h3 className="text-sm font-semibold text-[#14B8A6] flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add Service to AI Catalog
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <Input
                  label="Service Name"
                  placeholder="e.g., Root Touch-Up & Blowdry"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <Input
                label="Assigned Staff / Specialist"
                placeholder="e.g., Elena (Senior Stylist)"
                value={staffMember}
                onChange={(e) => setStaffMember(e.target.value)}
                icon={<User className="w-4 h-4" />}
              />
              <Input
                label="Price (USD)"
                type="number"
                placeholder="85"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                icon={<DollarSign className="w-4 h-4" />}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <Select
                label="Duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                options={[
                  { value: "15", label: "15 Minutes" },
                  { value: "30", label: "30 Minutes" },
                  { value: "45", label: "45 Minutes" },
                  { value: "60", label: "1 Hour" },
                  { value: "90", label: "1.5 Hours" },
                  { value: "120", label: "2 Hours" },
                ]}
              />
              <div className="md:col-span-2">
                <Input
                  label="Spoken Context for AI (What's included?)"
                  placeholder="e.g., Includes wash, scalp massage, and blowdry"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" className="w-full">
                <Plus className="w-4 h-4" /> Save Service
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {services.map((srv) => (
            <div
              key={srv.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 hover:border-[#14B8A6]/40 transition gap-3"
            >
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-lg bg-[#14B8A6]/15 text-[#14B8A6] mt-0.5">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-white text-sm">
                      {srv.name}
                    </h4>
                    <Badge variant="success">${srv.price}</Badge>
                    <Badge variant="default">
                      <Clock className="w-3 h-3 mr-1" /> {srv.durationMinutes}m
                    </Badge>
                    {srv.staffMember && (
                      <Badge variant="info">
                        <User className="w-3 h-3 mr-1" /> {srv.staffMember}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {srv.description}
                  </p>
                </div>
              </div>

              <button
                onClick={() => removeService(srv.id)}
                className="p-2 text-slate-500 hover:text-rose-400 transition cursor-pointer self-end sm:self-center"
                title="Remove Service"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="mt-8 flex justify-between">
          <Button variant="outline" onClick={prevStep}>
            ← Back
          </Button>
          <Button onClick={nextStep} disabled={services.length === 0}>
            Continue to Call Routing →
          </Button>
        </div>
      </Card>
    </div>
  );
};
